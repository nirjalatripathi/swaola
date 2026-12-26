import type {
    ApiBaseResponse,
    LoginResponse,
    PreferredLanguage,
    UserResponse,
} from "../types/api";
import { apiRequest } from "./apiClient";

export interface RegisterPayload {
    name: string;
    email: string;
    password: string;
    preferredLanguage: PreferredLanguage;
}

export interface LoginPayload {
    email: string;
    password: string;
}

export interface UpdateProfilePayload {
    name?: string;
    preferredLanguage?: PreferredLanguage;
}

export interface ChangePasswordPayload {
    currentPassword: string;
    newPassword: string;
}

export const authService = {
    register: (payload: RegisterPayload): Promise<UserResponse> =>
        apiRequest<UserResponse>("/api/auth/register", {
            method: "POST",
            body: payload,
            auth: false,
        }),

    login: (payload: LoginPayload): Promise<LoginResponse> =>
        apiRequest<LoginResponse>("/api/auth/login", {
            method: "POST",
            body: payload,
            auth: false,
        }),

    getMe: (signal?: AbortSignal): Promise<UserResponse> =>
        apiRequest<UserResponse>("/api/auth/me", {
            method: "GET",
            signal,
        }),

    updateProfile: (payload: UpdateProfilePayload): Promise<UserResponse> =>
        apiRequest<UserResponse>("/api/users/me", {
            method: "PATCH",
            body: payload,
        }),

    changePassword: (
        payload: ChangePasswordPayload
    ): Promise<ApiBaseResponse> =>
        apiRequest<ApiBaseResponse>("/api/users/me/password", {
            method: "PATCH",
            body: payload,
        }),
};
