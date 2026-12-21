import { Request, Response, NextFunction } from "express";
import {
    createWorkspace,
    getUserWorkspaces,
    getWorkspaceById,
    updateWorkspace,
    deleteWorkspace,
} from "../services/workspace.service.js";
import {
    createWorkspaceSchema,
    updateWorkspaceSchema,
    workspacePaginationSchema,
} from "../validators/workspace.validation.js";
import { sendValidationError } from "../utils/validation.js";

// Create a new workspace
export const create = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const validationResult = createWorkspaceSchema.safeParse(req.body);

        if (!validationResult.success) {
            sendValidationError(res, validationResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const workspace = await createWorkspace(ownerId, validationResult.data);

        res.status(201).json({
            success: true,
            message: "Workspace created successfully",
            workspace,
        });
    } catch (error) {
        next(error);
    }
};

// Get all workspaces for the authenticated user
export const getAll = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const queryResult = workspacePaginationSchema.safeParse(req.query);

        if (!queryResult.success) {
            sendValidationError(res, queryResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const result = await getUserWorkspaces(ownerId, queryResult.data);

        res.status(200).json({
            success: true,
            message: "Workspaces fetched successfully",
            workspaces: result.workspaces,
            pagination: result.pagination,
        });
    } catch (error) {
        next(error);
    }
};

// Get one workspace by ID
export const getOne = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const workspaceId = req.params.id as string;
        const workspace = await getWorkspaceById(workspaceId, ownerId);

        res.status(200).json({
            success: true,
            message: "Workspace fetched successfully",
            workspace,
        });
    } catch (error) {
        next(error);
    }
};

// Update a workspace by ID
export const update = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const validationResult = updateWorkspaceSchema.safeParse(req.body);

        if (!validationResult.success) {
            sendValidationError(res, validationResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const workspaceId = req.params.id as string;
        const workspace = await updateWorkspace(
            workspaceId,
            ownerId,
            validationResult.data
        );

        res.status(200).json({
            success: true,
            message: "Workspace updated successfully",
            workspace,
        });
    } catch (error) {
        next(error);
    }
};

// Delete a workspace by ID
export const remove = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const workspaceId = req.params.id as string;

        await deleteWorkspace(workspaceId, ownerId);

        res.status(200).json({
            success: true,
            message: "Workspace deleted successfully",
        });
    } catch (error) {
        next(error);
    }
};
