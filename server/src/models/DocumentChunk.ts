import mongoose, { Document, Schema } from "mongoose";

export interface IDocumentChunk extends Document {
    documentId: mongoose.Types.ObjectId;
    workspaceId: mongoose.Types.ObjectId;
    ownerId: mongoose.Types.ObjectId;
    chunkIndex: number;
    text: string;
    pageNumber: number;
    embedding: number[];
    embeddingModel: string | null;
    embeddingDimensions: number | null;
    embeddingUpdatedAt: Date | null;
    createdAt: Date;
}

const documentChunkSchema = new Schema<IDocumentChunk>(
    {
        documentId: {
            type: Schema.Types.ObjectId,
            ref: "Document",
            required: true,
            index: true,
        },

        workspaceId: {
            type: Schema.Types.ObjectId,
            ref: "Workspace",
            required: true,
        },

        ownerId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        chunkIndex: {
            type: Number,
            required: true,
            min: 0,
        },

        text: {
            type: String,
            required: true,
            trim: true,
        },

        pageNumber: {
            type: Number,
            required: true,
            min: 1,
        },

        embedding: {
            type: [Number],
            default: [],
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

        embeddingUpdatedAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
    }
);

documentChunkSchema.index({ workspaceId: 1, ownerId: 1 });
documentChunkSchema.index({ ownerId: 1, workspaceId: 1, documentId: 1 });
documentChunkSchema.index({ documentId: 1, chunkIndex: 1 });

const DocumentChunk = mongoose.model<IDocumentChunk>(
    "DocumentChunk",
    documentChunkSchema
);

export default DocumentChunk;
