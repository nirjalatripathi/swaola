import { Request, Response, NextFunction } from "express";
import {
    uploadDocumentToWorkspace,
    listWorkspaceDocuments,
    getDocumentById,
    deleteDocument,
} from "../services/document.service.js";
import {
    processDocument,
    scheduleDocumentProcessing,
    getDocumentChunks,
} from "../services/pdfProcessing.service.js";
import {
    documentListQuerySchema,
    processDocumentQuerySchema,
    chunkListQuerySchema,
} from "../validators/document.validation.js";
import { sendValidationError } from "../utils/validation.js";

// Upload a PDF document to a workspace
export const uploadDocument = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const workspaceId = req.params.id as string;

        const document = await uploadDocumentToWorkspace(
            workspaceId,
            ownerId,
            req.file
        );

        scheduleDocumentProcessing(document.id.toString(), ownerId);

        res.status(201).json({
            success: true,
            message: "Document uploaded successfully",
            document,
        });
    } catch (error) {
        next(error);
    }
};

// List documents in a workspace
export const listDocuments = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const queryResult = documentListQuerySchema.safeParse(req.query);

        if (!queryResult.success) {
            sendValidationError(res, queryResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const workspaceId = req.params.id as string;

        const result = await listWorkspaceDocuments(
            workspaceId,
            ownerId,
            queryResult.data
        );

        res.status(200).json({
            success: true,
            message: "Documents fetched successfully",
            documents: result.documents,
            pagination: result.pagination,
        });
    } catch (error) {
        next(error);
    }
};

// Get a single document's details
export const getOne = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const documentId = req.params.id as string;

        const document = await getDocumentById(documentId, ownerId);

        res.status(200).json({
            success: true,
            message: "Document fetched successfully",
            document,
        });
    } catch (error) {
        next(error);
    }
};

// Delete a document
export const remove = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const documentId = req.params.id as string;

        await deleteDocument(documentId, ownerId);

        res.status(200).json({
            success: true,
            message: "Document deleted successfully",
        });
    } catch (error) {
        next(error);
    }
};

// Trigger PDF text extraction and chunking for a document
export const processOne = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const queryResult = processDocumentQuerySchema.safeParse(req.query);

        if (!queryResult.success) {
            sendValidationError(res, queryResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const documentId = req.params.id as string;

        const result = await processDocument(documentId, ownerId, {
            force: queryResult.data.force,
        });

        res.status(200).json({
            success: true,
            message: "Document processed successfully",
            document: result.document,
            chunkCount: result.chunkCount,
        });
    } catch (error) {
        next(error);
    }
};

// List extracted chunks for an owned document
export const getChunks = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const queryResult = chunkListQuerySchema.safeParse(req.query);

        if (!queryResult.success) {
            sendValidationError(res, queryResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const documentId = req.params.id as string;

        const result = await getDocumentChunks(
            documentId,
            ownerId,
            queryResult.data.page,
            queryResult.data.limit
        );

        res.status(200).json({
            success: true,
            message: "Document chunks fetched successfully",
            chunks: result.chunks,
            pagination: result.pagination,
        });
    } catch (error) {
        next(error);
    }
};
