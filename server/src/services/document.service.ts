import mongoose from "mongoose";
import DocumentModel, { IDocument } from "../models/Document.js";
import DocumentChunk from "../models/DocumentChunk.js";
import CoverageAudit from "../models/CoverageAudit.js";
import AppError from "../utils/AppError.js";
import {
    sanitizeOriginalFilename,
    validateUploadedPdf,
} from "../utils/pdfValidation.js";
import { verifyWorkspaceOwnership } from "./workspace.service.js";
import { IStorageService, storageService } from "./storage.service.js";
import { DocumentListQueryInput } from "../validators/document.validation.js";

export const formatDocument = (doc: IDocument) => ({
    id: doc._id,
    workspaceId: doc.workspaceId,
    ownerId: doc.ownerId,
    originalName: doc.originalName,
    mimeType: doc.mimeType,
    fileSize: doc.fileSize,
    status: doc.status,
    pageCount: doc.pageCount,
    errorMessage: doc.errorMessage,
    embeddingModel: doc.embeddingModel ?? null,
    embeddingDimensions: doc.embeddingDimensions ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
});

// Verify document exists and belongs to the authenticated user
export const verifyDocumentOwnership = async (
    documentId: string,
    ownerId: string
): Promise<IDocument> => {
    if (!mongoose.isValidObjectId(documentId)) {
        throw new AppError("Invalid document ID", 400);
    }

    const doc = await DocumentModel.findById(documentId);

    if (!doc) {
        throw new AppError("Document not found", 404);
    }

    if (doc.ownerId.toString() !== ownerId) {
        throw new AppError(
            "You do not have permission to access this document",
            403
        );
    }

    return doc;
};

// Upload a PDF into an owned workspace
export const uploadDocumentToWorkspace = async (
    workspaceId: string,
    ownerId: string,
    file: Express.Multer.File | undefined,
    storage: IStorageService = storageService
) => {
    await verifyWorkspaceOwnership(workspaceId, ownerId);
    const validFile = validateUploadedPdf(file);

    const safeOriginalName = sanitizeOriginalFilename(validFile.originalname);

    const { storageKey } = await storage.saveFile({
        buffer: validFile.buffer,
        ownerId,
        workspaceId,
    });

    try {
        const doc = await DocumentModel.create({
            workspaceId,
            ownerId,
            originalName: safeOriginalName,
            storageKey,
            mimeType: validFile.mimetype,
            fileSize: validFile.size,
            status: "uploaded",
            pageCount: 0,
            errorMessage: null,
            embeddingModel: null,
            embeddingDimensions: null,
        });

        return formatDocument(doc);
    } catch (error) {
        // Clean up stored PDF if database save fails
        await storage.deleteFile(storageKey);
        throw error;
    }
};

// List documents in an owned workspace with pagination
export const listWorkspaceDocuments = async (
    workspaceId: string,
    ownerId: string,
    query: DocumentListQueryInput
) => {
    await verifyWorkspaceOwnership(workspaceId, ownerId);

    const { page, limit, status } = query;
    const skip = (page - 1) * limit;

    const filter: Record<string, unknown> = { workspaceId, ownerId };
    if (status) {
        filter.status = status;
    }

    const [documents, total] = await Promise.all([
        DocumentModel.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit),
        DocumentModel.countDocuments(filter),
    ]);

    return {
        documents: documents.map(formatDocument),
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    };
};

// Get one document owned by the authenticated user
export const getDocumentById = async (documentId: string, ownerId: string) => {
    const doc = await verifyDocumentOwnership(documentId, ownerId);
    return formatDocument(doc);
};

// Delete a document and its stored file
export const deleteDocument = async (
    documentId: string,
    ownerId: string,
    storage: IStorageService = storageService
): Promise<void> => {
    const doc = await verifyDocumentOwnership(documentId, ownerId);

    await DocumentChunk.deleteMany({ documentId, ownerId });

    const deleted = await DocumentModel.findOneAndDelete({
        _id: documentId,
        ownerId,
    });

    if (!deleted) {
        throw new AppError("Document not found", 404);
    }

    // Mark coverage audits referencing this document as stale
    if (
        mongoose.connection.readyState === 1 ||
        CoverageAudit.updateMany !== mongoose.Model.updateMany
    ) {
        await CoverageAudit.updateMany(
            {
                ownerId,
                "documentSnapshots.documentId": new mongoose.Types.ObjectId(
                    documentId
                ),
            },
            {
                $set: {
                    isStale: true,
                    staleReason:
                        "A study document included in this audit was deleted",
                },
            }
        );
    }

    await storage.deleteFile(doc.storageKey);
};
