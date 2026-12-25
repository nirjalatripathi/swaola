import type { ApiFieldError } from "../types/api";

const TOKEN_STORAGE_KEY = "token";
const DEFAULT_API_BASE_URL = "http://localhost:5000";

export class ApiError extends Error {
    public readonly statusCode: number;
    public readonly errors?: ApiFieldError[];

    constructor(
        message: string,
        statusCode: number,
        errors?: ApiFieldError[]
    ) {
        super(message);
        this.name = "ApiError";
        this.statusCode = statusCode;
        this.errors = errors;
        Object.setPrototypeOf(this, new.target.prototype);
    }
}

export const getApiBaseUrl = (): string => {
    const envUrl =
        typeof import.meta !== "undefined" &&
        import.meta.env &&
        typeof import.meta.env.VITE_API_BASE_URL === "string"
            ? import.meta.env.VITE_API_BASE_URL
            : "";

    return (envUrl.trim() || DEFAULT_API_BASE_URL).replace(/\/+$/, "");
};

export const getAuthToken = (): string | null => {
    if (typeof window === "undefined") {
        return null;
    }
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
};

export const setAuthToken = (token: string): void => {
    if (typeof window !== "undefined") {
        window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    }
};

export const clearAuthToken = (): void => {
    if (typeof window !== "undefined") {
        window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
};

type UnauthorizedListener = () => void;
let unauthorizedListener: UnauthorizedListener | null = null;

export const setUnauthorizedListener = (
    listener: UnauthorizedListener | null
): void => {
    unauthorizedListener = listener;
};

const notifyUnauthorized = (): void => {
    clearAuthToken();
    if (unauthorizedListener) {
        unauthorizedListener();
    }
};

const buildErrorMessage = (
    data: { message?: string; errors?: ApiFieldError[] } | null,
    fallback: string
): string => {
    if (data?.errors && data.errors.length > 0) {
        return data.errors.map((err) => err.message).join(" ");
    }
    return data?.message || fallback;
};

export interface ApiRequestOptions {
    method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    body?: unknown;
    auth?: boolean;
    signal?: AbortSignal;
}

export const apiRequest = async <T>(
    path: string,
    options: ApiRequestOptions = {}
): Promise<T> => {
    const { method = "GET", body, auth = true, signal } = options;
    const headers: Record<string, string> = {};

    if (body !== undefined) {
        headers["Content-Type"] = "application/json";
    }

    if (auth) {
        const token = getAuthToken();
        if (token) {
            headers.Authorization = `Bearer ${token}`;
        }
    }

    let response: Response;
    try {
        response = await fetch(`${getApiBaseUrl()}${path}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal,
        });
    } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
            throw error;
        }
        throw new ApiError(
            "Unable to reach the Swaola server. Please check that the backend is running.",
            0
        );
    }

    let data: (T & { message?: string; errors?: ApiFieldError[] }) | null =
        null;
    try {
        data = (await response.json()) as (T & {
            message?: string;
            errors?: ApiFieldError[];
        }) | null;
    } catch {
        data = null;
    }

    if (!response.ok) {
        if (response.status === 401 && auth) {
            notifyUnauthorized();
        }
        throw new ApiError(
            buildErrorMessage(data, `Request failed with status ${response.status}`),
            response.status,
            data?.errors
        );
    }

    return data as T;
};

export const uploadWithProgress = <T>(
    path: string,
    formData: FormData,
    onProgress?: (percent: number) => void
): Promise<T> => {
    return new Promise<T>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", `${getApiBaseUrl()}${path}`);

        const token = getAuthToken();
        if (token) {
            xhr.setRequestHeader("Authorization", `Bearer ${token}`);
        }

        xhr.upload.onprogress = (event) => {
            if (event.lengthComputable && onProgress) {
                const percent = Math.round((event.loaded / event.total) * 100);
                onProgress(percent);
            }
        };

        xhr.onload = () => {
            let parsed:
                | (T & { message?: string; errors?: ApiFieldError[] })
                | null = null;
            try {
                parsed = JSON.parse(xhr.responseText) as
                    | (T & { message?: string; errors?: ApiFieldError[] })
                    | null;
            } catch {
                parsed = null;
            }

            if (xhr.status >= 200 && xhr.status < 300) {
                resolve(parsed as T);
                return;
            }

            if (xhr.status === 401) {
                notifyUnauthorized();
            }

            reject(
                new ApiError(
                    buildErrorMessage(
                        parsed,
                        `Upload failed with status ${xhr.status}`
                    ),
                    xhr.status,
                    parsed?.errors
                )
            );
        };

        xhr.onerror = () => {
            reject(
                new ApiError(
                    "Network error while uploading file. Please try again.",
                    0
                )
            );
        };

        xhr.send(formData);
    });
};
