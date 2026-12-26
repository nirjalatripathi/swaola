import { Request, Response, NextFunction } from "express";
import {
    cancelJob,
    getJobById,
    listWorkspaceJobs,
} from "../services/jobQueue.service.js";
import { sendValidationError } from "../utils/validation.js";
import { jobListQuerySchema } from "../validators/coverageAudit.validation.js";

export const listWorkspaceJobsHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const queryResult = jobListQuerySchema.safeParse(req.query);
        if (!queryResult.success) {
            sendValidationError(res, queryResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const workspaceId = req.params.id as string;
        const result = await listWorkspaceJobs(
            workspaceId,
            ownerId,
            queryResult.data
        );

        res.status(200).json({
            success: true,
            message: "Background jobs fetched successfully",
            jobs: result.jobs,
            pagination: result.pagination,
        });
    } catch (error) {
        next(error);
    }
};

export const getJobHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const jobId = req.params.id as string;
        const job = await getJobById(jobId, ownerId);

        res.status(200).json({
            success: true,
            message: "Background job fetched successfully",
            job,
        });
    } catch (error) {
        next(error);
    }
};

export const cancelJobHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const jobId = req.params.id as string;
        const job = await cancelJob(jobId, ownerId);

        res.status(200).json({
            success: true,
            message: "Background job cancelled",
            job,
        });
    } catch (error) {
        next(error);
    }
};
