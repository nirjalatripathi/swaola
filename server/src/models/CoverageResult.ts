import mongoose, { Document, Schema } from "mongoose";

export type TopicCoverageStatus =
    | "covered"
    | "partial"
    | "missing"
    | "not_checked";
export type RetrievalSourceType = "vector" | "keyword" | "hybrid";

export interface IVerifiedEvidenceItem {
    documentId: mongoose.Types.ObjectId;
    documentName: string;
    chunkId: mongoose.Types.ObjectId;
    pageNumber: number;
    snippet: string;
    similarityScore: number | null;
    retrievalSource: RetrievalSourceType;
}

export interface ICoverageResult extends Document {
    auditId: mongoose.Types.ObjectId;
    ownerId: mongoose.Types.ObjectId;
    workspaceId: mongoose.Types.ObjectId;
    syllabusId: mongoose.Types.ObjectId;
    unitId: string;
    unitTitle: string;
    topicId: string;
    topicTitle: string;
    subtopicTitles: string[];
    order: number;
    effectiveStatus: TopicCoverageStatus;
    aiAssessment: {
        status: TopicCoverageStatus;
        confidence: number;
        explanation: string;
        uncertaintyNote: string | null;
        topSimilarityScore: number | null;
        matchedTerms: string[];
        failureReason: string | null;
        evaluatedAt: Date;
    };
    userOverride: {
        isOverridden: boolean;
        status: TopicCoverageStatus | null;
        reason: string | null;
        updatedAt: Date | null;
    };
    evidence: IVerifiedEvidenceItem[];
    createdAt: Date;
    updatedAt: Date;
}

const evidenceSchema = new Schema<IVerifiedEvidenceItem>(
    {
        documentId: {
            type: Schema.Types.ObjectId,
            ref: "Document",
            required: true,
        },
        documentName: { type: String, required: true, trim: true, maxlength: 255 },
        chunkId: {
            type: Schema.Types.ObjectId,
            ref: "DocumentChunk",
            required: true,
        },
        pageNumber: { type: Number, required: true, min: 1 },
        snippet: { type: String, required: true, trim: true, maxlength: 1200 },
        similarityScore: { type: Number, default: null },
        retrievalSource: {
            type: String,
            enum: ["vector", "keyword", "hybrid"],
            required: true,
        },
    },
    { _id: false }
);

const coverageResultSchema = new Schema<ICoverageResult>(
    {
        auditId: {
            type: Schema.Types.ObjectId,
            ref: "CoverageAudit",
            required: true,
        },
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
        unitId: { type: String, required: true, trim: true },
        unitTitle: { type: String, required: true, trim: true },
        topicId: { type: String, required: true, trim: true },
        topicTitle: { type: String, required: true, trim: true },
        subtopicTitles: { type: [String], default: [] },
        order: { type: Number, required: true, min: 0 },
        effectiveStatus: {
            type: String,
            enum: ["covered", "partial", "missing", "not_checked"],
            required: true,
        },
        aiAssessment: {
            type: {
                status: {
                    type: String,
                    enum: ["covered", "partial", "missing", "not_checked"],
                    required: true,
                },
                confidence: { type: Number, required: true, min: 0, max: 1 },
                explanation: { type: String, required: true, trim: true },
                uncertaintyNote: { type: String, default: null },
                topSimilarityScore: { type: Number, default: null },
                matchedTerms: { type: [String], default: [] },
                failureReason: { type: String, default: null },
                evaluatedAt: { type: Date, required: true },
            },
            required: true,
            _id: false,
        },
        userOverride: {
            type: {
                isOverridden: { type: Boolean, default: false },
                status: {
                    type: String,
                    enum: ["covered", "partial", "missing", "not_checked", null],
                    default: null,
                },
                reason: { type: String, trim: true, default: null, maxlength: 500 },
                updatedAt: { type: Date, default: null },
            },
            default: () => ({
                isOverridden: false,
                status: null,
                reason: null,
                updatedAt: null,
            }),
            _id: false,
        },
        evidence: {
            type: [evidenceSchema],
            default: [],
        },
    },
    {
        timestamps: true,
    }
);

coverageResultSchema.index({ auditId: 1, order: 1 });
coverageResultSchema.index({ auditId: 1, effectiveStatus: 1, order: 1 });
coverageResultSchema.index({ auditId: 1, topicId: 1 }, { unique: true });
coverageResultSchema.index({ ownerId: 1, workspaceId: 1 });

const CoverageResult = mongoose.model<ICoverageResult>(
    "CoverageResult",
    coverageResultSchema
);

export default CoverageResult;
