import mongoose, { Document, Schema } from "mongoose";

export type MessageRole = "user" | "assistant";

export interface IMessageCitation {
    documentId: mongoose.Types.ObjectId;
    documentName: string;
    pageNumber: number;
    chunkId: mongoose.Types.ObjectId;
    score?: number;
}

export interface IMessage extends Document {
    conversationId: mongoose.Types.ObjectId;
    ownerId: mongoose.Types.ObjectId;
    role: MessageRole;
    content: string;
    citations: IMessageCitation[];
    insufficientEvidence: boolean;
    createdAt: Date;
}

const citationSchema = new Schema<IMessageCitation>(
    {
        documentId: {
            type: Schema.Types.ObjectId,
            ref: "Document",
            required: true,
        },

        documentName: {
            type: String,
            required: true,
            trim: true,
        },

        pageNumber: {
            type: Number,
            required: true,
            min: 1,
        },

        chunkId: {
            type: Schema.Types.ObjectId,
            ref: "DocumentChunk",
            required: true,
        },

        score: {
            type: Number,
        },
    },
    { _id: false }
);

const messageSchema = new Schema<IMessage>(
    {
        conversationId: {
            type: Schema.Types.ObjectId,
            ref: "Conversation",
            required: true,
        },

        ownerId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        role: {
            type: String,
            enum: ["user", "assistant"],
            required: true,
        },

        content: {
            type: String,
            required: true,
            trim: true,
        },

        citations: {
            type: [citationSchema],
            default: [],
        },

        insufficientEvidence: {
            type: Boolean,
            default: false,
        },
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
    }
);

messageSchema.index({ conversationId: 1, createdAt: 1 });
messageSchema.index({ ownerId: 1, conversationId: 1, createdAt: 1 });

const Message = mongoose.model<IMessage>("Message", messageSchema);

export default Message;
