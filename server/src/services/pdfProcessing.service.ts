import mongoose from "mongoose";
import DocumentChunk from "../models/DocumentChunk.js";
import AppError from "../utils/AppError.js";
import { chunkExtractedPages } from "../utils/textChunker.js";
import {
    formatDocument,
    verifyDocumentOwnership,
} from "./document.service.js";
import {
    EmbeddingService,
    embeddingService as defaultEmbeddingService,
} from "./embedding/embedding.service.js";
import { extractTextFromPdfBuffer } from "./pdfExtraction.service.js";
import { IStorageService, storageService } from "./storage.service.js";

export interface ProcessDocumentOptions {
    force?: boolean;
    storage?: IStorageService;
    embeddingService?: EmbeddingService;
}

// Extract text, split into page-attributed chunks, generate embeddings, and persist
export const processDocument = async (
    documentId: string,
    ownerId: string,
    options: ProcessDocumentOptions = {}
) => {
    const storage = options.storage ?? storageService;
    const embedder = options.embeddingService ?? defaultEmbeddingService;
    const doc = await verifyDocumentOwnership(documentId, ownerId);

    if (doc.status === "processing") {
        throw new AppError("Document is already being processed", 409);
    }

    if (doc.status === "completed" && !options.force) {
        throw new AppError("Document has already been processed", 409);
    }

    doc.status = "processing";
    doc.errorMessage = null;
    await doc.save();

    try {
        const pdfBuffer = await storage.readFile(doc.storageKey);
        const extracted = await extractTextFromPdfBuffer(pdfBuffer);
        const chunks = chunkExtractedPages(extracted.pages);

        if (chunks.length === 0) {
            throw new AppError(
                "PDF contains no extractable text after chunking",
                422
            );
        }

        const embeddingResult = await embedder.generateBatchEmbeddings(
            chunks.map((chunk) => chunk.text),
            {
                taskType: "RETRIEVAL_DOCUMENT",
                title: doc.originalName,
            }
        );

        const now = new Date();

        // Remove any previous chunks before inserting new ones (safe for retries)
        await DocumentChunk.deleteMany({
            documentId: doc._id,
            ownerId: doc.ownerId,
        });

        await DocumentChunk.insertMany(
            chunks.map((chunk, index) => ({
                documentId: doc._id,
                workspaceId: doc.workspaceId,
                ownerId: doc.ownerId,
                chunkIndex: chunk.chunkIndex,
                text: chunk.text,
                pageNumber: chunk.pageNumber,
                embedding: embeddingResult.embeddings[index],
                embeddingModel: embeddingResult.model,
                embeddingDimensions: embeddingResult.dimensions,
                embeddingUpdatedAt: now,
            }))
        );

        doc.status = "completed";
        doc.pageCount = extracted.pageCount;
        doc.errorMessage = null;
        doc.embeddingModel = embeddingResult.model;
        doc.embeddingDimensions = embeddingResult.dimensions;
        await doc.save();

        return {
            document: formatDocument(doc),
            chunkCount: chunks.length,
        };
    } catch (error) {
        doc.status = "failed";
        doc.errorMessage =
            error instanceof Error ? error.message : "PDF processing failed";

        try {
            await doc.save();
        } catch (saveError) {
            console.error("Failed to persist document error status:", saveError);
        }

        throw error;
    }
};

// Trigger asynchronous PDF processing when MongoDB is connected
export const scheduleDocumentProcessing = (
    documentId: string,
    ownerId: string
): void => {
    if (mongoose.connection.readyState !== 1) {
        return;
    }

    setImmediate(() => {
        void processDocument(documentId, ownerId).catch((error) => {
            console.error(
                `Background PDF processing failed for document ${documentId}:`,
                error
            );
        });
    });
};

// List extracted chunks for an owned document with pagination
export const getDocumentChunks = async (
    documentId: string,
    ownerId: string,
    page = 1,
    limit = 20
) => {
    await verifyDocumentOwnership(documentId, ownerId);

    const skip = (page - 1) * limit;
    const filter = { documentId, ownerId };

    const [chunks, total] = await Promise.all([
        DocumentChunk.find(filter)
            .sort({ chunkIndex: 1 })
            .skip(skip)
            .limit(limit),
        DocumentChunk.countDocuments(filter),
    ]);

    return {
        chunks: chunks.map((chunk) => ({
            id: chunk._id,
            documentId: chunk.documentId,
            workspaceId: chunk.workspaceId,
            chunkIndex: chunk.chunkIndex,
            pageNumber: chunk.pageNumber,
            text: chunk.text,
            createdAt: chunk.createdAt,
        })),
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    };
};
