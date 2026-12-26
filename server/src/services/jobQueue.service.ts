import crypto from "node:crypto";
import os from "node:os";
import mongoose from "mongoose";
import BackgroundJob, {
    BackgroundJobType,
    IBackgroundJob,
} from "../models/BackgroundJob.js";
import CoverageAudit from "../models/CoverageAudit.js";
import Syllabus from "../models/Syllabus.js";
import AppError from "../utils/AppError.js";
import { logger } from "../utils/logger.js";
import { JobListQueryInput } from "../validators/coverageAudit.validation.js";
import { runCoverageAudit } from "./coverageAudit.service.js";
import { extractSyllabusStructure } from "./syllabus.service.js";
import { verifyWorkspaceOwnership } from "./workspace.service.js";

const DEFAULT_POLL_INTERVAL_MS = 2000;
const DEFAULT_LEASE_MS = 120000;
const DEFAULT_HEARTBEAT_MS = 20000;
const DEFAULT_MAX_CONCURRENT_JOBS = 2;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BACKOFF_BASE_MS = 3000;

const parsePositiveIntEnv = (
    raw: string | undefined,
    fallback: number
): number => {
    if (!raw || !raw.trim()) {
        return fallback;
    }
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

export const formatBackgroundJob = (job: IBackgroundJob) => ({
    id: job._id.toString(),
    ownerId: job.ownerId.toString(),
    workspaceId: job.workspaceId.toString(),
    jobType: job.jobType,
    targetId: job.targetId.toString(),
    status: job.status,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    progress: job.progress,
    lastError: job.lastError ?? null,
    nextRunAt: job.nextRunAt,
    startedAt: job.startedAt ?? null,
    completedAt: job.completedAt ?? null,
    cancelledAt: job.cancelledAt ?? null,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
});

const isRetryableJobError = (error: unknown): boolean => {
    if (error instanceof AppError) {
        return (
            error.statusCode === 429 ||
            error.statusCode === 502 ||
            error.statusCode === 503 ||
            error.statusCode === 504
        );
    }

    if (error instanceof Error) {
        const msg = error.message.toLowerCase();
        return (
            msg.includes("rate limit") ||
            msg.includes("timed out") ||
            msg.includes("network") ||
            msg.includes("temporarily unavailable")
        );
    }

    return false;
};

export interface EnqueueJobInput {
    ownerId: string;
    workspaceId: string;
    jobType: BackgroundJobType;
    targetId: string;
    dedupeKey?: string;
    maxAttempts?: number;
    totalItems?: number;
    payload?: Record<string, unknown>;
}

export const enqueueJob = async (input: EnqueueJobInput) => {
    const dedupeKey = input.dedupeKey ?? `${input.jobType}:${input.targetId}`;

    const existing = await BackgroundJob.findOne({
        dedupeKey,
        status: { $in: ["queued", "running"] },
    });

    if (existing) {
        throw new AppError(
            "An identical background job is already queued or running",
            409
        );
    }

    try {
        const job = await BackgroundJob.create({
            ownerId: input.ownerId,
            workspaceId: input.workspaceId,
            jobType: input.jobType,
            targetId: input.targetId,
            dedupeKey,
            status: "queued",
            attempts: 0,
            maxAttempts: input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
            nextRunAt: new Date(),
            progress: {
                current: 0,
                total: input.totalItems ?? 0,
                percent: 0,
                stage: "queued",
            },
            payload: input.payload ?? {},
        });

        triggerEmbeddedWorkerTick();
        return formatBackgroundJob(job);
    } catch (error) {
        const err = error as { code?: number };
        if (err?.code === 11000) {
            throw new AppError(
                "An identical background job is already queued or running",
                409
            );
        }
        throw error;
    }
};

export const getJobById = async (jobId: string, ownerId: string) => {
    if (!mongoose.isValidObjectId(jobId)) {
        throw new AppError("Invalid job ID", 400);
    }

    const job = await BackgroundJob.findById(jobId);
    if (!job) {
        throw new AppError("Background job not found", 404);
    }

    if (job.ownerId.toString() !== ownerId) {
        throw new AppError(
            "You do not have permission to access this background job",
            403
        );
    }

    return formatBackgroundJob(job);
};

export const listWorkspaceJobs = async (
    workspaceId: string,
    ownerId: string,
    query: JobListQueryInput
) => {
    await verifyWorkspaceOwnership(workspaceId, ownerId);

    const { page, limit, status, jobType } = query;
    const skip = (page - 1) * limit;
    const filter: Record<string, unknown> = { workspaceId, ownerId };

    if (status) {
        filter.status = status;
    }
    if (jobType) {
        filter.jobType = jobType;
    }

    const [jobs, total] = await Promise.all([
        BackgroundJob.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit),
        BackgroundJob.countDocuments(filter),
    ]);

    return {
        jobs: jobs.map(formatBackgroundJob),
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    };
};

export const cancelJob = async (jobId: string, ownerId: string) => {
    if (!mongoose.isValidObjectId(jobId)) {
        throw new AppError("Invalid job ID", 400);
    }

    const job = await BackgroundJob.findById(jobId);
    if (!job) {
        throw new AppError("Background job not found", 404);
    }

    if (job.ownerId.toString() !== ownerId) {
        throw new AppError(
            "You do not have permission to cancel this background job",
            403
        );
    }

    if (job.status === "completed" || job.status === "failed") {
        throw new AppError(
            `Cannot cancel job that has already ${job.status}`,
            409
        );
    }

    if (job.status === "cancelled") {
        return formatBackgroundJob(job);
    }

    job.status = "cancelled";
    job.cancelledAt = new Date();
    job.progress = {
        ...job.progress,
        stage: "cancelled",
    };
    await job.save();

    if (job.jobType === "coverage_audit") {
        await CoverageAudit.findOneAndUpdate(
            {
                _id: job.targetId,
                ownerId: job.ownerId,
                status: { $in: ["queued", "processing"] },
            },
            {
                $set: {
                    status: "cancelled",
                    cancelledAt: new Date(),
                },
            }
        );
    }

    return formatBackgroundJob(job);
};

// Reclaim jobs whose worker lease expired (server crash/restart recovery)
export const reclaimExpiredJobs = async (
    now = new Date()
): Promise<{ requeued: number; failed: number }> => {
    const expiredJobs = await BackgroundJob.find({
        status: "running",
        leaseExpiresAt: { $lt: now },
    });

    let requeued = 0;
    let failed = 0;

    for (const job of expiredJobs) {
        if (job.attempts < job.maxAttempts) {
            job.status = "queued";
            job.workerId = null;
            job.leaseExpiresAt = null;
            job.nextRunAt = now;
            job.lastError = "Recovered stale job after worker lease expired";
            job.progress = {
                ...job.progress,
                stage: "requeued_after_recovery",
            };
            await job.save();
            requeued += 1;
        } else {
            const failureMessage =
                "Background job exceeded maximum retry attempts after worker interruption";
            job.status = "failed";
            job.workerId = null;
            job.leaseExpiresAt = null;
            job.lastError = failureMessage;
            job.completedAt = now;
            await job.save();

            if (job.jobType === "syllabus_extraction") {
                await Syllabus.findOneAndUpdate(
                    { _id: job.targetId, status: "processing" },
                    {
                        $set: {
                            status: "failed",
                            errorMessage: failureMessage,
                        },
                    }
                );
            } else if (job.jobType === "coverage_audit") {
                await CoverageAudit.findOneAndUpdate(
                    {
                        _id: job.targetId,
                        status: { $in: ["queued", "processing"] },
                    },
                    {
                        $set: {
                            status: "failed",
                            errorMessage: failureMessage,
                        },
                    }
                );
            }
            failed += 1;
        }
    }

    return { requeued, failed };
};

export interface ExecuteJobDeps {
    extractSyllabusFn?: typeof extractSyllabusStructure;
    runAuditFn?: typeof runCoverageAudit;
    backoffBaseMs?: number;
}

export const executeClaimedJob = async (
    job: IBackgroundJob,
    workerId: string,
    deps: ExecuteJobDeps = {}
): Promise<void> => {
    const extractFn = deps.extractSyllabusFn ?? extractSyllabusStructure;
    const auditFn = deps.runAuditFn ?? runCoverageAudit;
    const leaseMs = parsePositiveIntEnv(
        process.env.JOB_LEASE_MS,
        DEFAULT_LEASE_MS
    );
    const heartbeatMs = parsePositiveIntEnv(
        process.env.JOB_HEARTBEAT_MS,
        DEFAULT_HEARTBEAT_MS
    );
    const backoffBaseMs =
        deps.backoffBaseMs ??
        parsePositiveIntEnv(
            process.env.JOB_BACKOFF_BASE_MS,
            DEFAULT_BACKOFF_BASE_MS
        );

    const heartbeatTimer = setInterval(() => {
        void BackgroundJob.findOneAndUpdate(
            { _id: job._id, status: "running", workerId },
            {
                $set: {
                    heartbeatAt: new Date(),
                    leaseExpiresAt: new Date(Date.now() + leaseMs),
                },
            }
        ).catch(() => {});
    }, heartbeatMs);

    heartbeatTimer.unref?.();

    try {
        if (job.jobType === "syllabus_extraction") {
            await BackgroundJob.findByIdAndUpdate(job._id, {
                $set: { "progress.stage": "extracting_syllabus" },
            });

            await extractFn(job.targetId.toString(), job.ownerId.toString());

            await BackgroundJob.findOneAndUpdate(
                { _id: job._id, status: "running" },
                {
                    $set: {
                        status: "completed",
                        completedAt: new Date(),
                        leaseExpiresAt: null,
                        progress: {
                            current: 1,
                            total: 1,
                            percent: 100,
                            stage: "completed",
                        },
                    },
                }
            );
        } else if (job.jobType === "coverage_audit") {
            await auditFn(job.targetId.toString(), job.ownerId.toString(), {
                isCancelledFn: async () => {
                    const current = await BackgroundJob.findById(
                        job._id
                    ).select("status");
                    return current?.status === "cancelled";
                },
                onProgressFn: async (progress) => {
                    await BackgroundJob.findOneAndUpdate(
                        { _id: job._id, status: "running" },
                        {
                            $set: {
                                heartbeatAt: new Date(),
                                leaseExpiresAt: new Date(Date.now() + leaseMs),
                                progress: {
                                    current: progress.processedTopics,
                                    total: progress.totalTopics,
                                    percent: progress.percent,
                                    stage: progress.currentTopicTitle
                                        ? `evaluating:${progress.currentTopicTitle}`
                                        : "finalizing",
                                },
                            },
                        }
                    );
                },
            });

            const freshJob = await BackgroundJob.findById(job._id).select(
                "status progress"
            );
            if (freshJob && freshJob.status !== "cancelled") {
                freshJob.status = "completed";
                freshJob.completedAt = new Date();
                freshJob.leaseExpiresAt = null;
                freshJob.progress = {
                    current: freshJob.progress?.total ?? 1,
                    total: freshJob.progress?.total ?? 1,
                    percent: 100,
                    stage: "completed",
                };
                await freshJob.save();
            }
        }
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Job execution failed";
        const canRetry =
            isRetryableJobError(error) && job.attempts < job.maxAttempts;

        if (canRetry) {
            const isRateLimited =
                error instanceof AppError && error.statusCode === 429;
            const multiplier = isRateLimited ? 2 : 1;
            const delayMs =
                backoffBaseMs *
                multiplier *
                Math.pow(2, Math.max(0, job.attempts - 1));

            await BackgroundJob.findOneAndUpdate(
                { _id: job._id, status: "running" },
                {
                    $set: {
                        status: "queued",
                        workerId: null,
                        leaseExpiresAt: null,
                        nextRunAt: new Date(Date.now() + delayMs),
                        lastError: errorMessage,
                        "progress.stage": "retry_scheduled",
                    },
                }
            );
            logger.warn(
                {
                    jobId: job._id.toString(),
                    attempt: job.attempts,
                    delayMs,
                    err: error,
                },
                "Background job scheduled for retry with exponential backoff"
            );
        } else {
            await BackgroundJob.findOneAndUpdate(
                { _id: job._id, status: { $ne: "cancelled" } },
                {
                    $set: {
                        status: "failed",
                        workerId: null,
                        leaseExpiresAt: null,
                        completedAt: new Date(),
                        lastError: errorMessage,
                        "progress.stage": "failed",
                    },
                }
            );
            logger.error(
                { jobId: job._id.toString(), err: error },
                "Background job failed permanently"
            );
        }
    } finally {
        clearInterval(heartbeatTimer);
    }
};

export const processNextQueuedJob = async (
    workerId: string,
    deps: ExecuteJobDeps = {}
): Promise<boolean> => {
    const now = new Date();
    const leaseMs = parsePositiveIntEnv(
        process.env.JOB_LEASE_MS,
        DEFAULT_LEASE_MS
    );

    const claimed = await BackgroundJob.findOneAndUpdate(
        {
            status: "queued",
            nextRunAt: { $lte: now },
        },
        {
            $set: {
                status: "running",
                workerId,
                heartbeatAt: now,
                leaseExpiresAt: new Date(now.getTime() + leaseMs),
            },
            $inc: { attempts: 1 },
        },
        {
            sort: { nextRunAt: 1, createdAt: 1 },
            returnDocument: "after",
        }
    );

    if (!claimed) {
        return false;
    }

    if (!claimed.startedAt) {
        claimed.startedAt = now;
        await claimed.save();
    }

    await executeClaimedJob(claimed, workerId, deps);
    return true;
};

let pollTimer: NodeJS.Timeout | null = null;
let activeWorkers = 0;
let workerInstanceId = `${os.hostname()}-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;

const drainQueue = async () => {
    if (mongoose.connection.readyState !== 1) {
        return;
    }

    const maxConcurrent = parsePositiveIntEnv(
        process.env.MAX_CONCURRENT_JOBS,
        DEFAULT_MAX_CONCURRENT_JOBS
    );

    try {
        await reclaimExpiredJobs();
    } catch (error) {
        logger.error({ err: error }, "Failed to reclaim expired background jobs");
    }

    while (activeWorkers < maxConcurrent) {
        activeWorkers += 1;
        let worked = false;
        try {
            worked = await processNextQueuedJob(workerInstanceId);
        } catch (error) {
            logger.error({ err: error }, "Background job worker loop error");
        } finally {
            activeWorkers -= 1;
        }

        if (!worked) {
            break;
        }
    }
};

export const triggerEmbeddedWorkerTick = (): void => {
    if (process.env.JOB_WORKER_EMBEDDED === "false") {
        return;
    }
    if (
        process.env.NODE_ENV === "test" ||
        process.argv.some((arg) => arg.includes("--test"))
    ) {
        return;
    }
    if (mongoose.connection.readyState !== 1) {
        return;
    }

    setImmediate(() => {
        void drainQueue();
    });
};

export const startJobWorker = (modeLabel = "embedded"): void => {
    if (pollTimer) {
        return;
    }
    const pollMs = parsePositiveIntEnv(
        process.env.JOB_POLL_INTERVAL_MS,
        DEFAULT_POLL_INTERVAL_MS
    );

    workerInstanceId = `${modeLabel}-${os.hostname()}-${process.pid}-${crypto.randomUUID().slice(0, 6)}`;
    void drainQueue();
    pollTimer = setInterval(() => {
        void drainQueue();
    }, pollMs);
    pollTimer.unref?.();
    logger.info({ workerId: workerInstanceId, pollMs }, "Background job worker started");
};

export const stopJobWorker = (): void => {
    if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
    }
};
