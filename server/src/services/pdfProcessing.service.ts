import mongoose from "mongoose";
import { getEmbeddingConfig } from "../config/embedding.config.js";
import DocumentChunk from "../models/DocumentChunk.js";
import CoverageAudit from "../models/CoverageAudit.js";
import AppError from "../utils/AppError.js";
import { chunkExtractedPages } from "../utils/textChunker.js";
import {
    formatDocument,
    verifyDocumentOwnership,
} from "./document.service.js";
import {
    EmbeddableChunkInput,
    EmbeddingService,
    embeddingService as defaultEmbeddingService,
} from "./embedding/embedding.service.js";
import { extractTextFromPdfBuffer } from "./pdfExtraction.service.js";
import { IStorageService, storageService } from "./storage.service.js";

export interface ProcessDocumentOptions {
    force?: boolean;
    storage?: IStorageService;
    embeddingService?: EmbeddingService;
    batchSize?: number;
}

interface ChunkStateRecord extends EmbeddableChunkInput {
    chunkIndex: number;
    pageNumber: number;
}

// Extract text, split into page-attributed chunks, generate embeddings in batches, and persist
export const processDocument = async (
    documentId: string,
    ownerId: string,
    options: ProcessDocumentOptions = {}
) => {
    const storage = options.storage ?? storageService;
    const embedder = options.embeddingService ?? defaultEmbeddingService;
    const batchSize = options.batchSize ?? getEmbeddingConfig().batchSize;
    const doc = await verifyDocumentOwnership(documentId, ownerId);

    if (doc.status === "processing") {
        throw new AppError("Document is already being processed", 409);
    }

    if (doc.status === "completed" && !options.force) {
        throw new AppError("Document has already been processed", 409);
    }

    const previousStatus = doc.status;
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

        // Reuse existing chunks on retry when they match extracted text/pages
        const existingChunks =
            previousStatus === "failed" && !options.force
                ? await DocumentChunk.find({
                      documentId: doc._id,
                      ownerId: doc.ownerId,
                  }).sort({ chunkIndex: 1 })
                : [];

        const canReuseChunks =
            existingChunks.length === chunks.length &&
            existingChunks.every(
                (existing, idx) =>
                    existing.chunkIndex === chunks[idx].chunkIndex &&
                    existing.pageNumber === chunks[idx].pageNumber &&
                    existing.text === chunks[idx].text
            );

        let chunkStates: ChunkStateRecord[];

        if (canReuseChunks) {
            chunkStates = existingChunks.map((existing) => ({
                chunkIndex: existing.chunkIndex,
                pageNumber: existing.pageNumber,
                text: existing.text,
                embedding: existing.embedding,
                embeddingModel: existing.embeddingModel,
                embeddingDimensions: existing.embeddingDimensions,
            }));
        } else {
            // Clear stale chunks before inserting fresh extracted chunks (no duplicates)
            await DocumentChunk.deleteMany({
                documentId: doc._id,
                ownerId: doc.ownerId,
            });

            await DocumentChunk.insertMany(
                chunks.map((chunk) => ({
                    documentId: doc._id,
                    workspaceId: doc.workspaceId,
                    ownerId: doc.ownerId,
                    chunkIndex: chunk.chunkIndex,
                    text: chunk.text,
                    pageNumber: chunk.pageNumber,
                    embedding: [],
                    embeddingModel: null,
                    embeddingDimensions: null,
                    embeddingUpdatedAt: null,
                }))
            );

            chunkStates = chunks.map((chunk) => ({
                chunkIndex: chunk.chunkIndex,
                pageNumber: chunk.pageNumber,
                text: chunk.text,
                embedding: [],
                embeddingModel: null,
                embeddingDimensions: null,
            }));
        }

        let embeddedModel: string | null = doc.embeddingModel ?? null;
        let embeddedDimensions: number | null = doc.embeddingDimensions ?? null;

        // Process and persist embeddings batch-by-batch so partial progress survives retries
        for (let i = 0; i < chunkStates.length; i += batchSize) {
            const slice = chunkStates.slice(i, i + batchSize);
            const batchResults = await embedder.embedMissingChunks(slice, {
                taskType: "RETRIEVAL_DOCUMENT",
                title: doc.originalName,
            });

            if (batchResults.length > 0) {
                embeddedModel = batchResults[0].embeddingModel;
                embeddedDimensions = batchResults[0].embeddingDimensions;
            }

            const now = new Date();
            const updates = batchResults
                .map((result, offset) => ({
                    result,
                    chunkIndex: slice[offset].chunkIndex,
                }))
                .filter((item) => item.result.regenerated)
                .map((item) => ({
                    updateOne: {
                        filter: {
                            documentId: doc._id,
                            ownerId: doc.ownerId,
                            chunkIndex: item.chunkIndex,
                        },
                        update: {
                            $set: {
                                embedding: item.result.embedding,
                                embeddingModel: item.result.embeddingModel,
                                embeddingDimensions:
                                    item.result.embeddingDimensions,
                                embeddingUpdatedAt: now,
                            },
                        },
                    },
                }));

            if (updates.length > 0) {
                await DocumentChunk.bulkWrite(updates);
            }
        }

        doc.status = "completed";
        doc.pageCount = extracted.pageCount;
        doc.errorMessage = null;
        doc.embeddingModel = embeddedModel;
        doc.embeddingDimensions = embeddedDimensions;
        await doc.save();

        if (
            mongoose.connection.readyState === 1 ||
            CoverageAudit.updateMany !== mongoose.Model.updateMany
        ) {
            await CoverageAudit.updateMany(
                {
                    ownerId: doc.ownerId,
                    "documentSnapshots.documentId": doc._id,
                },
                {
                    $set: {
                        isStale: true,
                        staleReason:
                            "A study document included in this audit was reprocessed",
                    },
                }
            );
        }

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
            .select("-embedding")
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
            embeddingModel: chunk.embeddingModel ?? null,
            embeddingDimensions: chunk.embeddingDimensions ?? null,
            hasEmbedding: Boolean(
                chunk.embeddingModel && chunk.embeddingDimensions
            ),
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
