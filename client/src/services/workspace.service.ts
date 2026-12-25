import type {
    ApiBaseResponse,
    WorkspaceResponse,
    WorkspacesListResponse,
} from "../types/api";
import { apiRequest } from "./apiClient";

export interface WorkspacePayload {
    name: string;
    description?: string;
}

export interface UpdateWorkspacePayload {
    name?: string;
    description?: string;
}

export const workspaceService = {
    list: (
        page = 1,
        limit = 10,
        signal?: AbortSignal
    ): Promise<WorkspacesListResponse> =>
        apiRequest<WorkspacesListResponse>(
            `/api/workspaces?page=${page}&limit=${limit}`,
            { signal }
        ),

    getOne: (
        workspaceId: string,
        signal?: AbortSignal
    ): Promise<WorkspaceResponse> =>
        apiRequest<WorkspaceResponse>(`/api/workspaces/${workspaceId}`, {
            signal,
        }),

    create: (payload: WorkspacePayload): Promise<WorkspaceResponse> =>
        apiRequest<WorkspaceResponse>("/api/workspaces", {
            method: "POST",
            body: payload,
        }),

    update: (
        workspaceId: string,
        payload: UpdateWorkspacePayload
    ): Promise<WorkspaceResponse> =>
        apiRequest<WorkspaceResponse>(`/api/workspaces/${workspaceId}`, {
            method: "PATCH",
            body: payload,
        }),

    remove: (workspaceId: string): Promise<ApiBaseResponse> =>
        apiRequest<ApiBaseResponse>(`/api/workspaces/${workspaceId}`, {
            method: "DELETE",
        }),
};
