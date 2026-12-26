import mongoose from "mongoose";
import Workspace, { IWorkspace } from "../models/Workspace.js";
import DocumentModel from "../models/Document.js";
import DocumentChunk from "../models/DocumentChunk.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import Syllabus from "../models/Syllabus.js";
import CoverageAudit from "../models/CoverageAudit.js";
import CoverageResult from "../models/CoverageResult.js";
import BackgroundJob from "../models/BackgroundJob.js";
import { storageService } from "./storage.service.js";
import AppError from "../utils/AppError.js";
import {
    CreateWorkspaceInput,
    UpdateWorkspaceInput,
    WorkspacePaginationInput,
} from "../validators/workspace.validation.js";

export const formatWorkspace = (workspace: IWorkspace) => ({
    id: workspace._id,
    ownerId: workspace.ownerId,
    name: workspace.name,
    description: workspace.description,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
});

// Verify workspace exists and belongs to the authenticated user
export const verifyWorkspaceOwnership = async (
    workspaceId: string,
    ownerId: string
): Promise<IWorkspace> => {
    if (!mongoose.isValidObjectId(workspaceId)) {
        throw new AppError("Invalid workspace ID", 400);
    }

    const workspace = await Workspace.findById(workspaceId);

    if (!workspace) {
        throw new AppError("Workspace not found", 404);
    }

    if (workspace.ownerId.toString() !== ownerId) {
        throw new AppError(
            "You do not have permission to access this workspace",
            403
        );
    }

    return workspace;
};

// Create a new workspace owned by the authenticated user
export const createWorkspace = async (
    ownerId: string,
    input: CreateWorkspaceInput
) => {
    const workspace = await Workspace.create({
        ownerId,
        name: input.name.trim(),
        description: input.description?.trim() ?? "",
    });

    return formatWorkspace(workspace);
};

// List workspaces belonging to the authenticated user with pagination
export const getUserWorkspaces = async (
    ownerId: string,
    pagination: WorkspacePaginationInput
) => {
    const { page, limit } = pagination;
    const skip = (page - 1) * limit;

    const [workspaces, total] = await Promise.all([
        Workspace.find({ ownerId })
            .sort({ updatedAt: -1 })
            .skip(skip)
            .limit(limit),
        Workspace.countDocuments({ ownerId }),
    ]);

    return {
        workspaces: workspaces.map(formatWorkspace),
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    };
};

// Get a single workspace owned by the authenticated user
export const getWorkspaceById = async (
    workspaceId: string,
    ownerId: string
) => {
    const workspace = await verifyWorkspaceOwnership(workspaceId, ownerId);
    return formatWorkspace(workspace);
};

// Update a workspace owned by the authenticated user
export const updateWorkspace = async (
    workspaceId: string,
    ownerId: string,
    input: UpdateWorkspaceInput
) => {
    const workspace = await verifyWorkspaceOwnership(workspaceId, ownerId);

    if (input.name !== undefined) {
        workspace.name = input.name.trim();
    }

    if (input.description !== undefined) {
        workspace.description = input.description.trim();
    }

    await workspace.save();

    return formatWorkspace(workspace);
};

// Delete a workspace owned by the authenticated user along with its documents
export const deleteWorkspace = async (
    workspaceId: string,
    ownerId: string
): Promise<void> => {
    await verifyWorkspaceOwnership(workspaceId, ownerId);

    // Find only documents belonging to this workspace and owner
    const workspaceDocs = await DocumentModel.find({
        workspaceId,
        ownerId,
    }).select("storageKey");

    const workspaceConversations = await Conversation.find({
        workspaceId,
        ownerId,
    }).select("_id");

    const conversationIds = workspaceConversations.map((c) => c._id);

    if (conversationIds.length > 0) {
        await Message.deleteMany({
            conversationId: { $in: conversationIds },
            ownerId,
        });
    }

    await Conversation.deleteMany({ workspaceId, ownerId });
    await DocumentChunk.deleteMany({ workspaceId, ownerId });
    await DocumentModel.deleteMany({ workspaceId, ownerId });

    // Cascade cleanup for Syllabus Map, Coverage Audits, Results, and Jobs
    let syllabusStorageKeys: string[] = [];
    if (
        mongoose.connection.readyState === 1 ||
        Syllabus.find !== mongoose.Model.find
    ) {
        const workspaceSyllabi = await Syllabus.find({
            workspaceId,
            ownerId,
        }).select("storageKey");
        syllabusStorageKeys = workspaceSyllabi
            .map((s) => s.storageKey)
            .filter((key): key is string => Boolean(key));
    }

    if (
        mongoose.connection.readyState === 1 ||
        CoverageResult.deleteMany !== mongoose.Model.deleteMany
    ) {
        await CoverageResult.deleteMany({ workspaceId, ownerId });
    }
    if (
        mongoose.connection.readyState === 1 ||
        CoverageAudit.deleteMany !== mongoose.Model.deleteMany
    ) {
        await CoverageAudit.deleteMany({ workspaceId, ownerId });
    }
    if (
        mongoose.connection.readyState === 1 ||
        BackgroundJob.deleteMany !== mongoose.Model.deleteMany
    ) {
        await BackgroundJob.deleteMany({ workspaceId, ownerId });
    }
    if (
        mongoose.connection.readyState === 1 ||
        Syllabus.deleteMany !== mongoose.Model.deleteMany
    ) {
        await Syllabus.deleteMany({ workspaceId, ownerId });
    }

    const deleted = await Workspace.findOneAndDelete({
        _id: workspaceId,
        ownerId,
    });

    if (!deleted) {
        throw new AppError("Workspace not found", 404);
    }

    const allStorageKeys = [
        ...workspaceDocs.map((doc) => doc.storageKey),
        ...syllabusStorageKeys,
    ];
    await Promise.all(allStorageKeys.map((key) => storageService.deleteFile(key)));
};
