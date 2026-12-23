import mongoose, { Document, Schema } from "mongoose";

export type DocumentStatus =
    | "uploaded"
    | "processing"
    | "completed"
    | "failed";

export interface IDocument extends Document {
    workspaceId: mongoose.Types.ObjectId;
    ownerId: mongoose.Types.ObjectId;
    originalName: string;
    storageKey: string;
    mimeType: string;
    fileSize: number;
    status: DocumentStatus;
    pageCount: number;
    errorMessage: string | null;
    embeddingModel: string | null;
    embeddingDimensions: number | null;
    createdAt: Date;
    updatedAt: Date;
}

const documentSchema = new Schema<IDocument>(
    {
        workspaceId: {
            type: Schema.Types.ObjectId,
            ref: "Workspace",
            required: true,
            index: true,
        },

        ownerId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        originalName: {
            type: String,
            required: true,
            trim: true,
            maxlength: 255,
        },

        storageKey: {
            type: String,
            required: true,
            trim: true,
        },

        mimeType: {
            type: String,
            required: true,
        },

        fileSize: {
            type: Number,
            required: true,
            min: 1,
        },

        status: {
            type: String,
            enum: ["uploaded", "processing", "completed", "failed"],
            default: "uploaded",
        },

        pageCount: {
            type: Number,
            default: 0,
            min: 0,
        },

        errorMessage: {
            type: String,
            default: null,
        },

        embeddingModel: {
            type: String,
            default: null,
        },

        embeddingDimensions: {
            type: Number,
            default: null,
            min: 0,
        },
    },
    {
        timestamps: true,
    }
);

documentSchema.index({ ownerId: 1, workspaceId: 1, createdAt: -1 });

const DocumentModel = mongoose.model<IDocument>("Document", documentSchema);

export default DocumentModel;
