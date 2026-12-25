export type PreferredLanguage = "en" | "ne";

export interface ApiFieldError {
    field: string;
    message: string;
}

export interface ApiBaseResponse {
    success: boolean;
    message: string;
}

export interface PaginationMeta {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
}

export interface User {
    id: string;
    name: string;
    email: string;
    preferredLanguage: PreferredLanguage;
    createdAt?: string;
    updatedAt?: string;
}

export interface LoginResponse extends ApiBaseResponse {
    token: string;
    user: User;
}

export interface UserResponse extends ApiBaseResponse {
    user: User;
}

export interface Workspace {
    id: string;
    ownerId: string;
    name: string;
    description: string;
    createdAt: string;
    updatedAt: string;
}

export interface WorkspaceResponse extends ApiBaseResponse {
    workspace: Workspace;
}

export interface WorkspacesListResponse extends ApiBaseResponse {
    workspaces: Workspace[];
    pagination: PaginationMeta;
}

export type DocumentStatus =
    | "uploaded"
    | "processing"
    | "completed"
    | "failed";

export interface DocumentItem {
    id: string;
    workspaceId: string;
    ownerId: string;
    originalName: string;
    mimeType: string;
    fileSize: number;
    status: DocumentStatus;
    pageCount: number;
    errorMessage: string | null;
    embeddingModel: string | null;
    embeddingDimensions: number | null;
    createdAt: string;
    updatedAt: string;
}

export interface DocumentResponse extends ApiBaseResponse {
    document: DocumentItem;
}

export interface DocumentsListResponse extends ApiBaseResponse {
    documents: DocumentItem[];
    pagination: PaginationMeta;
}

export interface ProcessDocumentResponse extends ApiBaseResponse {
    document: DocumentItem;
    chunkCount: number;
}

export interface DocumentChunkItem {
    id: string;
    documentId: string;
    workspaceId: string;
    chunkIndex: number;
    pageNumber: number;
    text: string;
    embeddingModel: string | null;
    embeddingDimensions: number | null;
    hasEmbedding: boolean;
    createdAt: string;
}

export interface DocumentChunksResponse extends ApiBaseResponse {
    chunks: DocumentChunkItem[];
    pagination: PaginationMeta;
}

export interface Citation {
    documentId: string;
    documentName: string;
    pageNumber: number;
    chunkId: string;
    score?: number;
}

export interface Conversation {
    id: string;
    ownerId: string;
    workspaceId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
}

export interface ChatMessage {
    id: string;
    conversationId: string;
    role: "user" | "assistant";
    content: string;
    citations: Citation[];
    insufficientEvidence: boolean;
    createdAt: string;
}

export interface WorkspaceChatResponse extends ApiBaseResponse {
    conversation: Conversation;
    userMessage: ChatMessage;
    assistantMessage: ChatMessage;
    citations: Citation[];
    insufficientEvidence: boolean;
    modelUsed: string | null;
}

export interface ConversationsListResponse extends ApiBaseResponse {
    conversations: Conversation[];
    pagination: PaginationMeta;
}

export interface ConversationDetailResponse extends ApiBaseResponse {
    conversation: Conversation;
    messages: ChatMessage[];
    pagination: PaginationMeta;
}

export interface SemanticSearchResultItem {
    chunkId: string;
    documentId: string;
    documentName: string;
    workspaceId: string;
    pageNumber: number;
    chunkIndex: number;
    text: string;
    score: number;
}

export interface SemanticSearchResponse extends ApiBaseResponse {
    query: string;
    topK: number;
    model: string;
    dimensions: number;
    total: number;
    results: SemanticSearchResultItem[];
}
