import mongoose, { Document, Schema } from "mongoose";

export type SyllabusSourceType = "pdf" | "text";
export type SyllabusStatus =
    | "draft"
    | "processing"
    | "confirmed"
    | "failed";
export type SyllabusItemOrigin = "extracted" | "ai_suggested" | "user_added";

export interface ISyllabusSubtopic {
    subtopicId: string;
    title: string;
    description: string | null;
    keywords: string[];
    sourcePageNumber: number | null;
    origin: SyllabusItemOrigin;
    order: number;
}

export interface ISyllabusTopic {
    topicId: string;
    title: string;
    description: string | null;
    keywords: string[];
    aiSuggestedKeywords: string[];
    learningOutcomes: string[];
    sourcePageNumber: number | null;
    origin: SyllabusItemOrigin;
    order: number;
    subtopics: ISyllabusSubtopic[];
}

export interface ISyllabusUnit {
    unitId: string;
    unitNumber: string | null;
    title: string;
    description: string | null;
    sourcePageStart: number | null;
    sourcePageEnd: number | null;
    origin: SyllabusItemOrigin;
    order: number;
    topics: ISyllabusTopic[];
}

export interface ISyllabus extends Document {
    ownerId: mongoose.Types.ObjectId;
    workspaceId: mongoose.Types.ObjectId;
    title: string;
    sourceType: SyllabusSourceType;
    originalName: string | null;
    storageKey: string | null;
    mimeType: string | null;
    fileSize: number | null;
    pageCount: number;
    sourceText: string;
    inputHash: string;
    status: SyllabusStatus;
    errorMessage: string | null;
    revision: number;
    confirmedAt: Date | null;
    extractionMetadata: {
        model: string | null;
        promptVersion: string | null;
        extractedAt: Date | null;
        warnings: string[];
    };
    units: ISyllabusUnit[];
    createdAt: Date;
    updatedAt: Date;
}

const subtopicSchema = new Schema<ISyllabusSubtopic>(
    {
        subtopicId: { type: String, required: true, trim: true, maxlength: 80 },
        title: { type: String, required: true, trim: true, maxlength: 240 },
        description: { type: String, trim: true, default: null, maxlength: 1000 },
        keywords: { type: [String], default: [] },
        sourcePageNumber: { type: Number, default: null, min: 1 },
        origin: {
            type: String,
            enum: ["extracted", "ai_suggested", "user_added"],
            default: "extracted",
        },
        order: { type: Number, required: true, min: 0 },
    },
    { _id: false }
);

const topicSchema = new Schema<ISyllabusTopic>(
    {
        topicId: { type: String, required: true, trim: true, maxlength: 80 },
        title: { type: String, required: true, trim: true, maxlength: 240 },
        description: { type: String, trim: true, default: null, maxlength: 1500 },
        keywords: { type: [String], default: [] },
        aiSuggestedKeywords: { type: [String], default: [] },
        learningOutcomes: { type: [String], default: [] },
        sourcePageNumber: { type: Number, default: null, min: 1 },
        origin: {
            type: String,
            enum: ["extracted", "ai_suggested", "user_added"],
            default: "extracted",
        },
        order: { type: Number, required: true, min: 0 },
        subtopics: { type: [subtopicSchema], default: [] },
    },
    { _id: false }
);

const unitSchema = new Schema<ISyllabusUnit>(
    {
        unitId: { type: String, required: true, trim: true, maxlength: 80 },
        unitNumber: { type: String, trim: true, default: null, maxlength: 40 },
        title: { type: String, required: true, trim: true, maxlength: 240 },
        description: { type: String, trim: true, default: null, maxlength: 1500 },
        sourcePageStart: { type: Number, default: null, min: 1 },
        sourcePageEnd: { type: Number, default: null, min: 1 },
        origin: {
            type: String,
            enum: ["extracted", "ai_suggested", "user_added"],
            default: "extracted",
        },
        order: { type: Number, required: true, min: 0 },
        topics: { type: [topicSchema], default: [] },
    },
    { _id: false }
);

const syllabusSchema = new Schema<ISyllabus>(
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
        title: {
            type: String,
            required: true,
            trim: true,
            minlength: 1,
            maxlength: 160,
        },
        sourceType: {
            type: String,
            enum: ["pdf", "text"],
            required: true,
        },
        originalName: {
            type: String,
            trim: true,
            default: null,
            maxlength: 255,
        },
        storageKey: {
            type: String,
            trim: true,
            default: null,
        },
        mimeType: {
            type: String,
            default: null,
        },
        fileSize: {
            type: Number,
            default: null,
            min: 0,
        },
        pageCount: {
            type: Number,
            default: 0,
            min: 0,
        },
        sourceText: {
            type: String,
            default: "",
        },
        inputHash: {
            type: String,
            required: true,
            trim: true,
        },
        status: {
            type: String,
            enum: ["draft", "processing", "confirmed", "failed"],
            default: "processing",
        },
        errorMessage: {
            type: String,
            default: null,
        },
        revision: {
            type: Number,
            default: 1,
            min: 1,
        },
        confirmedAt: {
            type: Date,
            default: null,
        },
        extractionMetadata: {
            type: {
                model: { type: String, default: null },
                promptVersion: { type: String, default: null },
                extractedAt: { type: Date, default: null },
                warnings: { type: [String], default: [] },
            },
            default: () => ({
                model: null,
                promptVersion: null,
                extractedAt: null,
                warnings: [],
            }),
            _id: false,
        },
        units: {
            type: [unitSchema],
            default: [],
        },
    },
    {
        timestamps: true,
    }
);

syllabusSchema.index({ ownerId: 1, workspaceId: 1, createdAt: -1 });
syllabusSchema.index({ ownerId: 1, workspaceId: 1, inputHash: 1 });

const Syllabus = mongoose.model<ISyllabus>("Syllabus", syllabusSchema);

export default Syllabus;
