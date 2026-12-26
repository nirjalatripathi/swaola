import mongoose, { Document, Schema } from "mongoose";

export type BackgroundJobType = "syllabus_extraction" | "coverage_audit";
export type BackgroundJobStatus =
    | "queued"
    | "running"
    | "completed"
    | "failed"
    | "cancelled";

export interface IBackgroundJob extends Document {
    ownerId: mongoose.Types.ObjectId;
    workspaceId: mongoose.Types.ObjectId;
    jobType: BackgroundJobType;
    targetId: mongoose.Types.ObjectId;
    dedupeKey: string | null;
    status: BackgroundJobStatus;
    attempts: number;
    maxAttempts: number;
    nextRunAt: Date;
    workerId: string | null;
    leaseExpiresAt: Date | null;
    heartbeatAt: Date | null;
    progress: {
        current: number;
        total: number;
        percent: number;
        stage: string;
    };
    payload: Record<string, unknown>;
    lastError: string | null;
    startedAt: Date | null;
    completedAt: Date | null;
    cancelledAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

const backgroundJobSchema = new Schema<IBackgroundJob>(
    {
        ownerId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        workspaceId: {
            type: Schema.Types.ObjectId,
            ref: "Workspace",
            required: true,
        },
        jobType: {
            type: String,
            enum: ["syllabus_extraction", "coverage_audit"],
            required: true,
        },
        targetId: {
            type: Schema.Types.ObjectId,
            required: true,
        },
        dedupeKey: {
            type: String,
            trim: true,
            default: null,
        },
        status: {
            type: String,
            enum: ["queued", "running", "completed", "failed", "cancelled"],
            default: "queued",
        },
        attempts: {
            type: Number,
            default: 0,
            min: 0,
        },
        maxAttempts: {
            type: Number,
            default: 3,
            min: 1,
            max: 10,
        },
        nextRunAt: {
            type: Date,
            default: () => new Date(),
        },
        workerId: {
            type: String,
            default: null,
        },
        leaseExpiresAt: {
            type: Date,
            default: null,
        },
        heartbeatAt: {
            type: Date,
            default: null,
        },
        progress: {
            type: {
                current: { type: Number, default: 0, min: 0 },
                total: { type: Number, default: 0, min: 0 },
                percent: { type: Number, default: 0, min: 0, max: 100 },
                stage: { type: String, default: "queued" },
            },
            default: () => ({
                current: 0,
                total: 0,
                percent: 0,
                stage: "queued",
            }),
            _id: false,
        },
        payload: {
            type: Schema.Types.Mixed,
            default: {},
        },
        lastError: {
            type: String,
            default: null,
        },
        startedAt: { type: Date, default: null },
        completedAt: { type: Date, default: null },
        cancelledAt: { type: Date, default: null },
    },
    {
        timestamps: true,
    }
);

backgroundJobSchema.index({ status: 1, nextRunAt: 1, createdAt: 1 });
backgroundJobSchema.index({ status: 1, leaseExpiresAt: 1 });
backgroundJobSchema.index({ ownerId: 1, createdAt: -1 });
backgroundJobSchema.index({ targetId: 1, jobType: 1, createdAt: -1 });
backgroundJobSchema.index(
    { dedupeKey: 1 },
    {
        unique: true,
        partialFilterExpression: {
            dedupeKey: { $type: "string" },
            status: { $in: ["queued", "running"] },
        },
    }
);

const BackgroundJob = mongoose.model<IBackgroundJob>(
    "BackgroundJob",
    backgroundJobSchema
);

export default BackgroundJob;
