import { Request, Response, NextFunction } from "express";
import { semanticSearch } from "../services/semanticSearch.service.js";
import { semanticSearchSchema } from "../validators/search.validation.js";
import { sendValidationError } from "../utils/validation.js";

// Perform semantic search across documents in an owned workspace
export const searchWorkspace = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const validationResult = semanticSearchSchema.safeParse(req.body);

        if (!validationResult.success) {
            sendValidationError(res, validationResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const workspaceId = req.params.id as string;

        const searchResult = await semanticSearch({
            workspaceId,
            ownerId,
            query: validationResult.data.query,
            documentId: validationResult.data.documentId,
            topK: validationResult.data.topK,
        });

        res.status(200).json({
            success: true,
            message: "Semantic search completed successfully",
            ...searchResult,
        });
    } catch (error) {
        next(error);
    }
};
