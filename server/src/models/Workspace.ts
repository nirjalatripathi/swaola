import mongoose, { Document, Schema } from "mongoose";

export interface IWorkspace extends Document {
    ownerId: mongoose.Types.ObjectId;
    name: string;
    description: string;
    createdAt: Date;
    updatedAt: Date;
}

const workspaceSchema = new Schema<IWorkspace>(
    {
        ownerId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },

        name: {
            type: String,
            required: true,
            trim: true,
            minlength: 1,
            maxlength: 100,
        },

        description: {
            type: String,
            trim: true,
            default: "",
            maxlength: 500,
        },
    },
    {
        timestamps: true,
    }
);

workspaceSchema.index({ ownerId: 1, updatedAt: -1 });

const Workspace = mongoose.model<IWorkspace>("Workspace", workspaceSchema);

export default Workspace;
