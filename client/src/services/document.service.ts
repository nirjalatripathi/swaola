import type {
    ApiBaseResponse,
    DocumentChunksResponse,
    DocumentResponse,
    DocumentsListResponse,
    DocumentStatus,
    ProcessDocumentResponse,
} from "../types/api";
import { apiRequest, uploadWithProgress } from "./apiClient";

export const documentService = {
    listByWorkspace: (
        workspaceId: string,
        page = 1,
        limit = 20,
        status?: DocumentStatus,
        signal?: AbortSignal
    ): Promise<DocumentsListResponse> => {
        const params = new URLSearchParams({
            page: String(page),
            limit: String(limit),
        });
        if (status) {
            params.set("status", status);
        }
        return apiRequest<DocumentsListResponse>(
            `/api/workspaces/${workspaceId}/documents?${params.toString()}`,
            { signal }
        );
    },

    upload: (
        workspaceId: string,
        file: File,
        onProgress?: (percent: number) => void
    ): Promise<DocumentResponse> => {
        const formData = new FormData();
        formData.append("file", file);
        return uploadWithProgress<DocumentResponse>(
            `/api/workspaces/${workspaceId}/documents`,
            formData,
            onProgress
        );
    },

    getOne: (
        documentId: string,
        signal?: AbortSignal
    ): Promise<DocumentResponse> =>
        apiRequest<DocumentResponse>(`/api/documents/${documentId}`, {
            signal,
        }),

    remove: (documentId: string): Promise<ApiBaseResponse> =>
        apiRequest<ApiBaseResponse>(`/api/documents/${documentId}`, {
            method: "DELETE",
        }),

    process: (
        documentId: string,
        force = false
    ): Promise<ProcessDocumentResponse> =>
        apiRequest<ProcessDocumentResponse>(
            `/api/documents/${documentId}/process${force ? "?force=true" : ""}`,
            { method: "POST" }
        ),

    getChunks: (
        documentId: string,
        page = 1,
        limit = 50,
        signal?: AbortSignal
    ): Promise<DocumentChunksResponse> =>
        apiRequest<DocumentChunksResponse>(
            `/api/documents/${documentId}/chunks?page=${page}&limit=${limit}`,
            { signal }
        ),
};
