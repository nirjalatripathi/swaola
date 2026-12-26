import { Request, Response, NextFunction } from "express";
import Syllabus from "../models/Syllabus.js";
import { enqueueJob } from "../services/jobQueue.service.js";
import {
    confirmSyllabus,
    createSyllabusInWorkspace,
    deleteSyllabus,
    getSyllabusById,
    listWorkspaceSyllabi,
    updateSyllabusStructure,
    verifySyllabusOwnership,
} from "../services/syllabus.service.js";
import { sendValidationError } from "../utils/validation.js";
import {
    createSyllabusMultipartFieldsSchema,
    createSyllabusTextSchema,
    syllabusListQuerySchema,
    updateSyllabusSchema,
} from "../validators/syllabus.validation.js";

// Upload a syllabus PDF or submit pasted syllabus text for structured extraction
export const createSyllabusHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const workspaceId = req.params.id as string;

        let title: string | undefined;
        let rawText: string | undefined;

        if (req.file) {
            const fieldsResult = createSyllabusMultipartFieldsSchema.safeParse(
                req.body ?? {}
            );
            if (!fieldsResult.success) {
                sendValidationError(res, fieldsResult.error);
                return;
            }
            title = fieldsResult.data.title;
        } else {
            const bodyResult = createSyllabusTextSchema.safeParse(req.body);
            if (!bodyResult.success) {
                sendValidationError(res, bodyResult.error);
                return;
            }
            title = bodyResult.data.title;
            rawText = bodyResult.data.rawText;
        }

        const syllabus = await createSyllabusInWorkspace({
            workspaceId,
            ownerId,
            file: req.file,
            title,
            rawText,
        });

        const job = await enqueueJob({
            ownerId,
            workspaceId,
            jobType: "syllabus_extraction",
            targetId: syllabus.id,
            totalItems: 1,
        });

        res.status(201).json({
            success: true,
            message: "Syllabus saved and extraction job queued",
            syllabus,
            job,
        });
    } catch (error) {
        next(error);
    }
};

// List syllabi in an owned workspace
export const listSyllabiHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const queryResult = syllabusListQuerySchema.safeParse(req.query);
        if (!queryResult.success) {
            sendValidationError(res, queryResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const workspaceId = req.params.id as string;
        const result = await listWorkspaceSyllabi(
            workspaceId,
            ownerId,
            queryResult.data
        );

        res.status(200).json({
            success: true,
            message: "Syllabi fetched successfully",
            syllabi: result.syllabi,
            pagination: result.pagination,
        });
    } catch (error) {
        next(error);
    }
};

// Get full syllabus structure by ID
export const getSyllabusHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const syllabusId = req.params.id as string;
        const syllabus = await getSyllabusById(syllabusId, ownerId);

        res.status(200).json({
            success: true,
            message: "Syllabus fetched successfully",
            syllabus,
        });
    } catch (error) {
        next(error);
    }
};

// Edit syllabus title or units/topics/subtopics draft
export const updateSyllabusHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const bodyResult = updateSyllabusSchema.safeParse(req.body);
        if (!bodyResult.success) {
            sendValidationError(res, bodyResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const syllabusId = req.params.id as string;
        const syllabus = await updateSyllabusStructure(
            syllabusId,
            ownerId,
            bodyResult.data
        );

        res.status(200).json({
            success: true,
            message: "Syllabus updated successfully",
            syllabus,
        });
    } catch (error) {
        next(error);
    }
};

// Confirm a reviewed syllabus before running coverage audits
export const confirmSyllabusHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const syllabusId = req.params.id as string;
        const syllabus = await confirmSyllabus(syllabusId, ownerId);

        res.status(200).json({
            success: true,
            message: "Syllabus confirmed successfully",
            syllabus,
        });
    } catch (error) {
        next(error);
    }
};

// Re-queue AI extraction for a failed or draft syllabus
export const reprocessSyllabusHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const syllabusId = req.params.id as string;
        const existing = await verifySyllabusOwnership(syllabusId, ownerId);

        const job = await enqueueJob({
            ownerId,
            workspaceId: existing.workspaceId.toString(),
            jobType: "syllabus_extraction",
            targetId: existing._id.toString(),
            totalItems: 1,
        });

        await Syllabus.findByIdAndUpdate(existing._id, {
            $set: { status: "processing", errorMessage: null },
        });

        res.status(202).json({
            success: true,
            message: "Syllabus extraction queued",
            job,
        });
    } catch (error) {
        next(error);
    }
};

// Delete a syllabus, its stored file, and dependent audits
export const deleteSyllabusHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const syllabusId = req.params.id as string;
        await deleteSyllabus(syllabusId, ownerId);

        res.status(200).json({
            success: true,
            message: "Syllabus deleted successfully",
        });
    } catch (error) {
        next(error);
    }
};
