import { Request, Response, NextFunction } from "express";
import {
    chatInWorkspace,
    deleteUserConversation,
    getConversationWithMessages,
    listUserConversations,
} from "../services/chat.service.js";
import { sendValidationError } from "../utils/validation.js";
import {
    conversationDetailQuerySchema,
    conversationListQuerySchema,
    workspaceChatSchema,
} from "../validators/chat.validation.js";

// Ask a grounded RAG question in a workspace
export const chatInWorkspaceHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const validationResult = workspaceChatSchema.safeParse(req.body);

        if (!validationResult.success) {
            sendValidationError(res, validationResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const workspaceId = req.params.id as string;

        const result = await chatInWorkspace({
            workspaceId,
            ownerId,
            question: validationResult.data.question,
            conversationId: validationResult.data.conversationId,
            documentId: validationResult.data.documentId,
            topK: validationResult.data.topK,
        });

        const statusCode = validationResult.data.conversationId ? 200 : 201;

        res.status(statusCode).json({
            success: true,
            message: "Answer generated successfully",
            ...result,
        });
    } catch (error) {
        next(error);
    }
};

// List conversations for the authenticated user
export const listConversations = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const queryResult = conversationListQuerySchema.safeParse(req.query);

        if (!queryResult.success) {
            sendValidationError(res, queryResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const result = await listUserConversations(ownerId, queryResult.data);

        res.status(200).json({
            success: true,
            message: "Conversations fetched successfully",
            conversations: result.conversations,
            pagination: result.pagination,
        });
    } catch (error) {
        next(error);
    }
};

// Get a single owned conversation and its messages
export const getConversation = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const queryResult = conversationDetailQuerySchema.safeParse(req.query);

        if (!queryResult.success) {
            sendValidationError(res, queryResult.error);
            return;
        }

        const ownerId = res.locals.userId as string;
        const conversationId = req.params.id as string;

        const result = await getConversationWithMessages(
            conversationId,
            ownerId,
            queryResult.data
        );

        res.status(200).json({
            success: true,
            message: "Conversation fetched successfully",
            conversation: result.conversation,
            messages: result.messages,
            pagination: result.pagination,
        });
    } catch (error) {
        next(error);
    }
};

// Delete an owned conversation and all of its messages
export const deleteConversation = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const ownerId = res.locals.userId as string;
        const conversationId = req.params.id as string;

        await deleteUserConversation(conversationId, ownerId);

        res.status(200).json({
            success: true,
            message: "Conversation deleted successfully",
        });
    } catch (error) {
        next(error);
    }
};
