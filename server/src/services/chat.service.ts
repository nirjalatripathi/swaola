import mongoose from "mongoose";
import { getLlmConfig, LlmConfig } from "../config/llm.config.js";
import Conversation, { IConversation } from "../models/Conversation.js";
import Message, { IMessage } from "../models/Message.js";
import User from "../models/User.js";
import AppError from "../utils/AppError.js";
import {
    buildConversationTitle,
    buildGroundedUserPrompt,
    buildRagSystemInstruction,
    buildRetrievalQuery,
    CitationItem,
    getInsufficientEvidenceMessage,
    parseGroundedAnswer,
    stripSourceMarkers,
} from "../utils/ragPrompt.js";
import { createLlmProvider } from "./llm/llmProvider.factory.js";
import {
    ILlmProvider,
    LlmChatTurn,
    LlmProviderError,
} from "./llm/llmProvider.interface.js";
import {
    semanticSearch,
    SemanticSearchResponse,
} from "./semanticSearch.service.js";
import { verifyWorkspaceOwnership } from "./workspace.service.js";

export interface WorkspaceChatInput {
    workspaceId: string;
    ownerId: string;
    question: string;
    conversationId?: string;
    documentId?: string;
    topK?: number;
}

export interface ChatServiceDeps {
    searchFn?: typeof semanticSearch;
    llmProvider?: ILlmProvider;
    llmConfig?: LlmConfig;
    maxRetries?: number;
    baseDelayMs?: number;
}

const DEFAULT_LLM_RETRIES = 2;
const DEFAULT_LLM_RETRY_DELAY_MS = 300;

const sleep = (ms: number): Promise<void> =>
    ms <= 0
        ? Promise.resolve()
        : new Promise((resolve) => setTimeout(resolve, ms));

const formatRequiredId = (value: unknown, fieldName: string): string => {
    if (typeof value === "string") {
        const trimmed = value.trim();
        if (trimmed.length > 0) {
            return trimmed;
        }
    } else if (value !== null && value !== undefined) {
        if (
            typeof (value as { toHexString?: () => string }).toHexString ===
            "function"
        ) {
            const hex = (value as { toHexString: () => string }).toHexString();
            if (typeof hex === "string" && hex.trim().length > 0) {
                return hex.trim();
            }
        }

        if (
            typeof (value as { toString?: () => string }).toString ===
            "function"
        ) {
            const str = (value as { toString: () => string }).toString();
            if (
                typeof str === "string" &&
                str.trim().length > 0 &&
                str !== "[object Object]"
            ) {
                return str.trim();
            }
        }
    }

    throw new AppError(
        `Failed to serialize required identifier '${fieldName}'`,
        500
    );
};

export const formatConversation = (conversation: IConversation) => ({
    id: formatRequiredId(conversation._id, "conversation.id"),
    ownerId: formatRequiredId(conversation.ownerId, "conversation.ownerId"),
    workspaceId: formatRequiredId(
        conversation.workspaceId,
        "conversation.workspaceId"
    ),
    title: conversation.title,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
});

export const formatMessage = (message: IMessage) => ({
    id: formatRequiredId(message._id, "message.id"),
    conversationId: formatRequiredId(
        message.conversationId,
        "message.conversationId"
    ),
    role: message.role,
    content: message.content,
    citations: (message.citations ?? []).map((citation) => ({
        documentId: formatRequiredId(
            citation.documentId,
            "citation.documentId"
        ),
        documentName: citation.documentName,
        pageNumber: citation.pageNumber,
        chunkId: formatRequiredId(citation.chunkId, "citation.chunkId"),
        ...(citation.score !== undefined ? { score: citation.score } : {}),
    })),
    insufficientEvidence: message.insufficientEvidence ?? false,
    createdAt: message.createdAt,
});

const translateLlmError = (error: unknown): AppError => {
    if (error instanceof AppError) {
        return error;
    }

    if (error instanceof LlmProviderError) {
        if (error.statusCode === 429) {
            return new AppError(
                "AI answer service rate limit exceeded. Please try again shortly.",
                429
            );
        }

        if (error.statusCode === 401 || error.statusCode === 403) {
            return new AppError(
                "AI answer service authentication failed. Check provider configuration.",
                502
            );
        }

        if (error.statusCode === 400) {
            return new AppError(error.message, 400);
        }

        return new AppError(
            `AI answer generation failed: ${error.message}`,
            502
        );
    }

    return new AppError("AI answer generation failed unexpectedly", 502);
};

export const verifyConversationOwnership = async (
    conversationId: string,
    ownerId: string,
    expectedWorkspaceId?: string
): Promise<IConversation> => {
    if (!mongoose.isValidObjectId(conversationId)) {
        throw new AppError("Invalid conversation ID", 400);
    }

    const conversation = await Conversation.findById(conversationId);

    if (!conversation) {
        throw new AppError("Conversation not found", 404);
    }

    if (conversation.ownerId.toString() !== ownerId) {
        throw new AppError(
            "You do not have permission to access this conversation",
            403
        );
    }

    if (
        expectedWorkspaceId &&
        conversation.workspaceId.toString() !== expectedWorkspaceId
    ) {
        throw new AppError(
            "Conversation does not belong to the specified workspace",
            400
        );
    }

    return conversation;
};

const callLlmWithRetry = async (
    provider: ILlmProvider,
    systemInstruction: string,
    messages: LlmChatTurn[],
    maxRetries: number,
    baseDelayMs: number
) => {
    let attempt = 0;

    while (true) {
        try {
            return await provider.generateAnswer({
                systemInstruction,
                messages,
            });
        } catch (error) {
            if (
                error instanceof LlmProviderError &&
                error.retryable &&
                attempt < maxRetries
            ) {
                const delay = baseDelayMs * Math.pow(2, attempt);
                attempt += 1;
                await sleep(delay);
                continue;
            }

            throw translateLlmError(error);
        }
    }
};

export const chatInWorkspace = async (
    input: WorkspaceChatInput,
    deps: ChatServiceDeps = {}
) => {
    const cleanQuestion =
        typeof input.question === "string" ? input.question.trim() : "";

    if (!cleanQuestion) {
        throw new AppError("Question cannot be empty", 400);
    }

    const config = deps.llmConfig ?? getLlmConfig();
    const searchFn = deps.searchFn ?? semanticSearch;
    const maxRetries = deps.maxRetries ?? DEFAULT_LLM_RETRIES;
    const baseDelayMs = deps.baseDelayMs ?? DEFAULT_LLM_RETRY_DELAY_MS;

    // 1. Enforce workspace ownership before any retrieval or chat operations
    await verifyWorkspaceOwnership(input.workspaceId, input.ownerId);

    // 2. Load existing conversation and recent history if continuing a chat
    let existingConversation: IConversation | null = null;
    let historyTurns: LlmChatTurn[] = [];

    if (input.conversationId) {
        existingConversation = await verifyConversationOwnership(
            input.conversationId,
            input.ownerId,
            input.workspaceId
        );

        if (config.historyLimit > 0) {
            const recentMessages = await Message.find({
                conversationId: existingConversation._id,
                ownerId: input.ownerId,
            })
                .sort({ createdAt: -1 })
                .limit(config.historyLimit);

            historyTurns = [...recentMessages]
                .reverse()
                .map((msg) => ({
                    role: msg.role,
                    // Strip prior [Source N] markers so follow-ups do not echo stale citation numbers
                    content:
                        msg.role === "assistant"
                            ? stripSourceMarkers(msg.content)
                            : msg.content,
                }));
        }
    }

    // 3. Determine preferred language from User profile (fallback "en")
    const userDoc = await User.findById(input.ownerId).select(
        "preferredLanguage"
    );
    const preferredLanguage: "en" | "ne" =
        userDoc?.preferredLanguage === "ne" ? "ne" : "en";

    // 4. Retrieve relevant document chunks using existing semanticSearch
    const retrievalQuery = buildRetrievalQuery(cleanQuestion, historyTurns);
    const searchResult: SemanticSearchResponse = await searchFn({
        workspaceId: input.workspaceId,
        ownerId: input.ownerId,
        query: retrievalQuery,
        documentId: input.documentId,
        topK: input.topK ?? 5,
    });

    const relevantChunks = searchResult.results.filter(
        (chunk) => chunk.score >= config.minSimilarityScore
    );

    let answerText: string;
    let citations: CitationItem[];
    let insufficientEvidence: boolean;
    let modelUsed: string | null = null;

    // 5. Short-circuit when retrieved evidence is missing or below threshold
    if (relevantChunks.length === 0) {
        answerText = getInsufficientEvidenceMessage(
            cleanQuestion,
            preferredLanguage
        );
        citations = [];
        insufficientEvidence = true;
    } else {
        const llmProvider = deps.llmProvider ?? createLlmProvider(config);
        const systemInstruction = buildRagSystemInstruction(preferredLanguage);
        const groundedPrompt = buildGroundedUserPrompt(
            cleanQuestion,
            relevantChunks
        );

        const llmResult = await callLlmWithRetry(
            llmProvider,
            systemInstruction,
            [
                ...historyTurns,
                { role: "user", content: groundedPrompt },
            ],
            maxRetries,
            baseDelayMs
        );

        modelUsed = llmResult.model;
        const parsed = parseGroundedAnswer(llmResult.text, relevantChunks);
        answerText = parsed.answerText;
        insufficientEvidence = parsed.insufficientEvidence;
        citations = parsed.citations;
    }

    // 6. Persist conversation and messages only after answer generation succeeds
    let conversation: IConversation;
    if (existingConversation) {
        existingConversation.updatedAt = new Date();
        await existingConversation.save();
        conversation = existingConversation;
    } else {
        conversation = await Conversation.create({
            ownerId: input.ownerId,
            workspaceId: input.workspaceId,
            title: buildConversationTitle(cleanQuestion),
        });
    }

    const userMessage = await Message.create({
        conversationId: conversation._id,
        ownerId: input.ownerId,
        role: "user",
        content: cleanQuestion,
        citations: [],
        insufficientEvidence: false,
    });

    const assistantMessage = await Message.create({
        conversationId: conversation._id,
        ownerId: input.ownerId,
        role: "assistant",
        content: answerText,
        citations,
        insufficientEvidence,
    });

    return {
        conversation: formatConversation(conversation),
        userMessage: formatMessage(userMessage),
        assistantMessage: formatMessage(assistantMessage),
        citations,
        insufficientEvidence,
        modelUsed,
    };
};

export const listUserConversations = async (
    ownerId: string,
    query: { page: number; limit: number; workspaceId?: string }
) => {
    if (query.workspaceId) {
        await verifyWorkspaceOwnership(query.workspaceId, ownerId);
    }

    const filter: Record<string, unknown> = { ownerId };
    if (query.workspaceId) {
        filter.workspaceId = query.workspaceId;
    }

    const skip = (query.page - 1) * query.limit;

    const [conversations, total] = await Promise.all([
        Conversation.find(filter)
            .sort({ updatedAt: -1 })
            .skip(skip)
            .limit(query.limit),
        Conversation.countDocuments(filter),
    ]);

    return {
        conversations: conversations.map(formatConversation),
        pagination: {
            page: query.page,
            limit: query.limit,
            total,
            totalPages: Math.ceil(total / query.limit),
        },
    };
};

export const getConversationWithMessages = async (
    conversationId: string,
    ownerId: string,
    query: { page: number; limit: number }
) => {
    const conversation = await verifyConversationOwnership(
        conversationId,
        ownerId
    );

    const skip = (query.page - 1) * query.limit;
    const filter = {
        conversationId: conversation._id,
        ownerId,
    };

    const [messages, total] = await Promise.all([
        Message.find(filter)
            .sort({ createdAt: 1 })
            .skip(skip)
            .limit(query.limit),
        Message.countDocuments(filter),
    ]);

    return {
        conversation: formatConversation(conversation),
        messages: messages.map(formatMessage),
        pagination: {
            page: query.page,
            limit: query.limit,
            total,
            totalPages: Math.ceil(total / query.limit),
        },
    };
};

export const deleteUserConversation = async (
    conversationId: string,
    ownerId: string
): Promise<void> => {
    const conversation = await verifyConversationOwnership(
        conversationId,
        ownerId
    );

    await Message.deleteMany({
        conversationId: conversation._id,
        ownerId,
    });

    const deleted = await Conversation.findOneAndDelete({
        _id: conversation._id,
        ownerId,
    });

    if (!deleted) {
        throw new AppError("Conversation not found", 404);
    }
};
