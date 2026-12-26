import { Request, Response, NextFunction } from "express";
import CoverageAudit from "../models/CoverageAudit.js";
import {
    createCoverageAudit,
    deleteCoverageAudit,
    getCoverageAuditById,
    getCoverageAuditProgress,
    listCoverageAuditResults,
    listWorkspaceCoverageAudits,
    overrideCoverageResult,
} from "../services/coverageAudit.service.js";
import { enqueueJob } from "../services/jobQueue.service.js";
import { sendValidationError } from "../utils/validation.js";
import {
    coverageAuditListQuerySchema,
    coverageResultsQuerySchema,
    createCoverageAuditSchema,
    overrideCoverageResultSchema,
} from "../validators/coverageAudit.validation.js";

// Start an asynchronous coverage audit job for a confirmed syllabus
export const createCoverageAuditHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const bodyResult = createCoverageAuditSchema.safeParse(req.body);
        if (!bodyResult.success) {
            sendValidationError(res, bodyResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const workspaceId = req.params.id as string;

        const { audit, warnings } = await createCoverageAudit(
            workspaceId,
            ownerId,
            bodyResult.data
        );

        const job = await enqueueJob({
            ownerId,
            workspaceId,
            jobType: "coverage_audit",
            targetId: audit.id,
            dedupeKey: `coverage_audit:${audit.inputHash}`,
            totalItems: audit.progress.totalTopics,
        });

        await CoverageAudit.findByIdAndUpdate(audit.id, {
            $set: { jobId: job.id },
        });

        res.status(202).json({
            success: true,
            message: "Coverage audit queued successfully",
            audit: { ...audit, jobId: job.id },
            job,
            warnings,
        });
    } catch (error) {
        next(error);
    }
};

// List historical coverage audits in a workspace
export const listCoverageAuditsHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const queryResult = coverageAuditListQuerySchema.safeParse(req.query);
        if (!queryResult.success) {
            sendValidationError(res, queryResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const workspaceId = req.params.id as string;
        const result = await listWorkspaceCoverageAudits(
            workspaceId,
            ownerId,
            queryResult.data
        );

        res.status(200).json({
            success: true,
            message: "Coverage audits fetched successfully",
            audits: result.audits,
            pagination: result.pagination,
        });
    } catch (error) {
        next(error);
    }
};

// Get a single coverage audit overview
export const getCoverageAuditHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const auditId = req.params.id as string;
        const audit = await getCoverageAuditById(auditId, ownerId);

        res.status(200).json({
            success: true,
            message: "Coverage audit fetched successfully",
            audit,
        });
    } catch (error) {
        next(error);
    }
};

// Poll live progress and summary of a coverage audit
export const getCoverageAuditProgressHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const auditId = req.params.id as string;
        const progress = await getCoverageAuditProgress(auditId, ownerId);

        res.status(200).json({
            success: true,
            message: "Coverage audit progress fetched successfully",
            ...progress,
        });
    } catch (error) {
        next(error);
    }
};

// List verified topic coverage results and evidence for an audit
export const getCoverageAuditResultsHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const queryResult = coverageResultsQuerySchema.safeParse(req.query);
        if (!queryResult.success) {
            sendValidationError(res, queryResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const auditId = req.params.id as string;
        const data = await listCoverageAuditResults(
            auditId,
            ownerId,
            queryResult.data
        );

        res.status(200).json({
            success: true,
            message: "Coverage audit results fetched successfully",
            audit: data.audit,
            results: data.results,
            pagination: data.pagination,
        });
    } catch (error) {
        next(error);
    }
};

// Set or clear a user override while preserving the original AI assessment
export const overrideCoverageResultHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const bodyResult = overrideCoverageResultSchema.safeParse(req.body);
        if (!bodyResult.success) {
            sendValidationError(res, bodyResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const auditId = req.params.id as string;
        const topicId = req.params.topicId as string;

        const updated = await overrideCoverageResult(
            auditId,
            topicId,
            ownerId,
            bodyResult.data
        );

        res.status(200).json({
            success: true,
            message: "Coverage result override saved successfully",
            result: updated.result,
            summary: updated.summary,
        });
    } catch (error) {
        next(error);
    }
};

// Delete a coverage audit snapshot and its topic results
export const deleteCoverageAuditHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const auditId = req.params.id as string;

        await deleteCoverageAudit(auditId, ownerId);

        res.status(200).json({
            success: true,
            message: "Coverage audit deleted successfully",
        });
    } catch (error) {
        next(error);
    }
};
