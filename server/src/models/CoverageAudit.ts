import mongoose, { Document, Schema } from "mongoose";

export type CoverageAuditStatus =
    | "queued"
    | "processing"
    | "completed"
    | "failed"
    | "cancelled";
export type CoverageDocumentScope = "selected" | "all_completed";

export interface IDocumentSnapshot {
    documentId: mongoose.Types.ObjectId;
    originalName: string;
    documentUpdatedAt: Date;
    pageCount: number;
    embeddingModel: string | null;
}

export interface ICoverageAudit extends Document {
    ownerId: mongoose.Types.ObjectId;
    workspaceId: mongoose.Types.ObjectId;
    syllabusId: mongoose.Types.ObjectId;
    syllabusRevision: number;
    syllabusTitle: string;
    syllabusInputHash: string;
    documentScope: CoverageDocumentScope;
    documentSnapshots: IDocumentSnapshot[];
    inputHash: string;
    status: CoverageAuditStatus;
    isStale: boolean;
    staleReason: string | null;
    errorMessage: string | null;
    jobId: mongoose.Types.ObjectId | null;
    progress: {
        processedTopics: number;
        totalTopics: number;
        percent: number;
        currentTopicTitle: string | null;
    };
    summary: {
        totalTopics: number;
        coveredCount: number;
        partialCount: number;
        missingCount: number;
        notCheckedCount: number;
        overriddenCount: number;
        coveragePercentage: number;
    };
    aiMetadata: {
        embeddingModel: string | null;
        llmModel: string | null;
        promptVersion: string | null;
    };
    startedAt: Date | null;
    completedAt: Date | null;
    cancelledAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

const documentSnapshotSchema = new Schema<IDocumentSnapshot>(
    {
        documentId: {
            type: Schema.Types.ObjectId,
            ref: "Document",
            required: true,
        },
        originalName: { type: String, required: true, trim: true },
        documentUpdatedAt: { type: Date, required: true },
        pageCount: { type: Number, required: true, min: 0 },
        embeddingModel: { type: String, default: null },
    },
    { _id: false }
);

const coverageAuditSchema = new Schema<ICoverageAudit>(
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
        syllabusId: {
            type: Schema.Types.ObjectId,
            ref: "Syllabus",
            required: true,
        },
        syllabusRevision: {
            type: Number,
            required: true,
            min: 1,
        },
        syllabusTitle: {
            type: String,
            required: true,
            trim: true,
            maxlength: 160,
        },
        syllabusInputHash: {
            type: String,
            required: true,
            trim: true,
        },
        documentScope: {
            type: String,
            enum: ["selected", "all_completed"],
            required: true,
        },
        documentSnapshots: {
            type: [documentSnapshotSchema],
            default: [],
        },
        inputHash: {
            type: String,
            required: true,
            trim: true,
        },
        status: {
            type: String,
            enum: ["queued", "processing", "completed", "failed", "cancelled"],
            default: "queued",
        },
        isStale: {
            type: Boolean,
            default: false,
        },
        staleReason: {
            type: String,
            default: null,
        },
        errorMessage: {
            type: String,
            default: null,
        },
        jobId: {
            type: Schema.Types.ObjectId,
            ref: "BackgroundJob",
            default: null,
        },
        progress: {
            type: {
                processedTopics: { type: Number, default: 0, min: 0 },
                totalTopics: { type: Number, default: 0, min: 0 },
                percent: { type: Number, default: 0, min: 0, max: 100 },
                currentTopicTitle: { type: String, default: null },
            },
            default: () => ({
                processedTopics: 0,
                totalTopics: 0,
                percent: 0,
                currentTopicTitle: null,
            }),
            _id: false,
        },
        summary: {
            type: {
                totalTopics: { type: Number, default: 0, min: 0 },
                coveredCount: { type: Number, default: 0, min: 0 },
                partialCount: { type: Number, default: 0, min: 0 },
                missingCount: { type: Number, default: 0, min: 0 },
                notCheckedCount: { type: Number, default: 0, min: 0 },
                overriddenCount: { type: Number, default: 0, min: 0 },
                coveragePercentage: { type: Number, default: 0, min: 0, max: 100 },
            },
            default: () => ({
                totalTopics: 0,
                coveredCount: 0,
                partialCount: 0,
                missingCount: 0,
                notCheckedCount: 0,
                overriddenCount: 0,
                coveragePercentage: 0,
            }),
            _id: false,
        },
        aiMetadata: {
            type: {
                embeddingModel: { type: String, default: null },
                llmModel: { type: String, default: null },
                promptVersion: { type: String, default: null },
            },
            default: () => ({
                embeddingModel: null,
                llmModel: null,
                promptVersion: null,
            }),
            _id: false,
        },
        startedAt: { type: Date, default: null },
        completedAt: { type: Date, default: null },
        cancelledAt: { type: Date, default: null },
    },
    {
        timestamps: true,
    }
);

coverageAuditSchema.index({ ownerId: 1, workspaceId: 1, createdAt: -1 });
coverageAuditSchema.index({ ownerId: 1, syllabusId: 1, createdAt: -1 });
coverageAuditSchema.index({ ownerId: 1, inputHash: 1, createdAt: -1 });
coverageAuditSchema.index({ ownerId: 1, "documentSnapshots.documentId": 1 });

const CoverageAudit = mongoose.model<ICoverageAudit>(
    "CoverageAudit",
    coverageAuditSchema
);

export default CoverageAudit;
