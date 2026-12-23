import mongoose, { Document, Schema } from "mongoose";

export interface IConversation extends Document {
    ownerId: mongoose.Types.ObjectId;
    workspaceId: mongoose.Types.ObjectId;
    title: string;
    createdAt: Date;
    updatedAt: Date;
}

const conversationSchema = new Schema<IConversation>(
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
            maxlength: 120,
        },
    },
    {
        timestamps: true,
    }
);

conversationSchema.index({ ownerId: 1, updatedAt: -1 });
conversationSchema.index({ ownerId: 1, workspaceId: 1, updatedAt: -1 });

const Conversation = mongoose.model<IConversation>(
    "Conversation",
    conversationSchema
);

export default Conversation;
