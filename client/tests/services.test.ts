import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
    ApiError,
    clearAuthToken,
    getApiBaseUrl,
    getAuthToken,
    setAuthToken,
    setUnauthorizedListener,
} from "../src/services/apiClient";
import { authService } from "../src/services/auth.service";
import { chatService } from "../src/services/chat.service";
import { documentService } from "../src/services/document.service";
import { workspaceService } from "../src/services/workspace.service";

const originalFetch = globalThis.fetch;
const originalWindow = (globalThis as { window?: unknown }).window;

const installMockStorageWindow = () => {
    const store = new Map<string, string>();
    (globalThis as { window: unknown }).window = {
        localStorage: {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => {
                store.set(key, value);
            },
            removeItem: (key: string) => {
                store.delete(key);
            },
        },
    };
    return store;
};

afterEach(() => {
    globalThis.fetch = originalFetch;
    setUnauthorizedListener(null);
    if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
    } else {
        (globalThis as { window: unknown }).window = originalWindow;
    }
});

describe("apiClient and frontend service layer", () => {
    it("defaults API base URL to localhost:5000 when VITE env is absent", () => {
        assert.equal(getApiBaseUrl(), "http://localhost:5000");
    });

    it("stores, reads, and clears auth tokens safely", () => {
        installMockStorageWindow();
        assert.equal(getAuthToken(), null);
        setAuthToken("jwt-test-token");
        assert.equal(getAuthToken(), "jwt-test-token");
        clearAuthToken();
        assert.equal(getAuthToken(), null);
    });

    it("attaches Authorization header and parses backend validation errors", async () => {
        installMockStorageWindow();
        setAuthToken("jwt-123");

        let capturedUrl = "";
        let capturedHeaders: Record<string, string> = {};

        globalThis.fetch = (async (input, init) => {
            capturedUrl = String(input);
            capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
            return new Response(
                JSON.stringify({
                    success: false,
                    message: "Validation failed",
                    errors: [{ field: "name", message: "Name is too short." }],
                }),
                {
                    status: 400,
                    headers: { "Content-Type": "application/json" },
                }
            );
        }) as typeof fetch;

        await assert.rejects(
            () => workspaceService.create({ name: "A" }),
            (err: unknown) => {
                assert.ok(err instanceof ApiError);
                assert.equal(err.statusCode, 400);
                assert.equal(err.message, "Name is too short.");
                return true;
            }
        );

        assert.equal(capturedUrl, "http://localhost:5000/api/workspaces");
        assert.equal(capturedHeaders.Authorization, "Bearer jwt-123");
        assert.equal(capturedHeaders["Content-Type"], "application/json");
    });

    it("clears token and triggers unauthorized listener on 401", async () => {
        installMockStorageWindow();
        setAuthToken("expired-jwt");

        let notified = false;
        setUnauthorizedListener(() => {
            notified = true;
        });

        globalThis.fetch = (async () =>
            new Response(
                JSON.stringify({ success: false, message: "Unauthorized" }),
                {
                    status: 401,
                    headers: { "Content-Type": "application/json" },
                }
            )) as typeof fetch;

        await assert.rejects(
            () => authService.getMe(),
            (err: unknown) => err instanceof ApiError && err.statusCode === 401
        );

        assert.equal(notified, true);
        assert.equal(getAuthToken(), null);
    });

    it("does not send Authorization header on login/register public auth calls", async () => {
        installMockStorageWindow();
        setAuthToken("stale-token");

        let capturedHeaders: Record<string, string> = {};
        globalThis.fetch = (async (_input, init) => {
            capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
            return new Response(
                JSON.stringify({
                    success: true,
                    message: "Logged in",
                    token: "fresh-token",
                    user: {
                        id: "u1",
                        name: "Asha",
                        email: "asha@example.com",
                        preferredLanguage: "ne",
                    },
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
            );
        }) as typeof fetch;

        const res = await authService.login({
            email: "asha@example.com",
            password: "password123",
        });
        assert.equal(res.token, "fresh-token");
        assert.equal(capturedHeaders.Authorization, undefined);
    });

    it("builds document listing, processing, and chunk query strings accurately", async () => {
        const requestedUrls: string[] = [];
        globalThis.fetch = (async (input) => {
            requestedUrls.push(String(input));
            return new Response(
                JSON.stringify({
                    success: true,
                    message: "OK",
                    documents: [],
                    chunks: [],
                    pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
            );
        }) as typeof fetch;

        await documentService.listByWorkspace("ws1", 2, 10, "completed");
        await documentService.process("doc1", true);
        await documentService.getChunks("doc1", 3, 25);

        assert.equal(
            requestedUrls[0],
            "http://localhost:5000/api/workspaces/ws1/documents?page=2&limit=10&status=completed"
        );
        assert.equal(
            requestedUrls[1],
            "http://localhost:5000/api/documents/doc1/process?force=true"
        );
        assert.equal(
            requestedUrls[2],
            "http://localhost:5000/api/documents/doc1/chunks?page=3&limit=25"
        );
    });

    it("sends chat payloads and conversation filters to the RAG endpoints", async () => {
        const calls: Array<{ url: string; method?: string; body?: string }> =
            [];
        globalThis.fetch = (async (input, init) => {
            calls.push({
                url: String(input),
                method: init?.method,
                body:
                    typeof init?.body === "string" ? init.body : undefined,
            });
            return new Response(
                JSON.stringify({
                    success: true,
                    message: "OK",
                    conversations: [],
                    messages: [],
                    pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
            );
        }) as typeof fetch;

        await chatService.sendWorkspaceChat("ws1", {
            question: "Explain photosynthesis",
            conversationId: "conv1",
            documentId: "doc1",
        });
        await chatService.listConversations(1, 12, "ws1");
        await chatService.getConversation("conv1", 2, 50);
        await chatService.deleteConversation("conv1");

        assert.equal(
            calls[0].url,
            "http://localhost:5000/api/workspaces/ws1/chat"
        );
        assert.equal(calls[0].method, "POST");
        assert.deepEqual(JSON.parse(calls[0].body ?? "{}"), {
            question: "Explain photosynthesis",
            conversationId: "conv1",
            documentId: "doc1",
        });
        assert.equal(
            calls[1].url,
            "http://localhost:5000/api/conversations?page=1&limit=12&workspaceId=ws1"
        );
        assert.equal(
            calls[2].url,
            "http://localhost:5000/api/conversations/conv1?page=2&limit=50"
        );
        assert.equal(calls[3].url, "http://localhost:5000/api/conversations/conv1");
        assert.equal(calls[3].method, "DELETE");
    });
});
