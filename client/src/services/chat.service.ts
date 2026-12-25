import type {
    ApiBaseResponse,
    ConversationDetailResponse,
    ConversationsListResponse,
    SemanticSearchResponse,
    WorkspaceChatResponse,
} from "../types/api";
import { apiRequest } from "./apiClient";

export interface SendChatPayload {
    question: string;
    conversationId?: string;
    documentId?: string;
    topK?: number;
}

export interface SemanticSearchPayload {
    query: string;
    documentId?: string;
    topK?: number;
}

export const chatService = {
    sendWorkspaceChat: (
        workspaceId: string,
        payload: SendChatPayload
    ): Promise<WorkspaceChatResponse> =>
        apiRequest<WorkspaceChatResponse>(
            `/api/workspaces/${workspaceId}/chat`,
            {
                method: "POST",
                body: payload,
            }
        ),

    listConversations: (
        page = 1,
        limit = 20,
        workspaceId?: string,
        signal?: AbortSignal
    ): Promise<ConversationsListResponse> => {
        const params = new URLSearchParams({
            page: String(page),
            limit: String(limit),
        });
        if (workspaceId) {
            params.set("workspaceId", workspaceId);
        }
        return apiRequest<ConversationsListResponse>(
            `/api/conversations?${params.toString()}`,
            { signal }
        );
    },

    getConversation: (
        conversationId: string,
        page = 1,
        limit = 50,
        signal?: AbortSignal
    ): Promise<ConversationDetailResponse> =>
        apiRequest<ConversationDetailResponse>(
            `/api/conversations/${conversationId}?page=${page}&limit=${limit}`,
            { signal }
        ),

    deleteConversation: (conversationId: string): Promise<ApiBaseResponse> =>
        apiRequest<ApiBaseResponse>(`/api/conversations/${conversationId}`, {
            method: "DELETE",
        }),

    semanticSearch: (
        workspaceId: string,
        payload: SemanticSearchPayload
    ): Promise<SemanticSearchResponse> =>
        apiRequest<SemanticSearchResponse>(
            `/api/workspaces/${workspaceId}/search`,
            {
                method: "POST",
                body: payload,
            }
        ),
};
