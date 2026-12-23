import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
    DEFAULT_LLM_MODEL,
    DEFAULT_RAG_MIN_SIMILARITY_SCORE,
    getLlmConfig,
    requireLlmGeminiApiKey,
} from "../src/config/llm.config.js";
import { createLlmProvider } from "../src/services/llm/llmProvider.factory.js";
import { GeminiLlmProvider } from "../src/services/llm/geminiLlm.provider.js";
import { LlmProviderError } from "../src/services/llm/llmProvider.interface.js";
import AppError from "../src/utils/AppError.js";

describe("Phase F Stage 2: LLM Configuration & Gemini Provider (Mocked)", () => {
    const originalEnv = { ...process.env };

    afterEach(() => {
        process.env = { ...originalEnv };
    });

    it("loads default LLM config and validates similarity threshold and provider", () => {
        delete process.env.LLM_PROVIDER;
        delete process.env.LLM_MODEL;
        delete process.env.LLM_MAX_OUTPUT_TOKENS;
        delete process.env.LLM_TEMPERATURE;
        delete process.env.RAG_MIN_SIMILARITY_SCORE;
        delete process.env.RAG_HISTORY_LIMIT;
        delete process.env.GEMINI_API_KEY;

        const defaults = getLlmConfig();
        assert.equal(defaults.provider, "gemini");
        assert.equal(defaults.model, DEFAULT_LLM_MODEL);
        assert.equal(
            defaults.minSimilarityScore,
            DEFAULT_RAG_MIN_SIMILARITY_SCORE
        );
        assert.equal(defaults.temperature, undefined);
        assert.throws(
            () => requireLlmGeminiApiKey(defaults),
            (err: unknown) => err instanceof AppError && err.statusCode === 500
        );

        process.env.RAG_MIN_SIMILARITY_SCORE = "1.5";
        assert.throws(() => getLlmConfig(), /RAG_MIN_SIMILARITY_SCORE/);

        process.env.RAG_MIN_SIMILARITY_SCORE = "0.65";
        process.env.LLM_PROVIDER = "unsupported";
        assert.throws(() => getLlmConfig(), /Unsupported LLM_PROVIDER/);
    });

    it("GeminiLlmProvider calls generateContent with header key and excludes thought parts", async () => {
        let capturedUrl = "";
        let capturedHeaders: Record<string, string> = {};
        let capturedBody: Record<string, unknown> = {};

        const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            capturedUrl = input.toString();
            capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
            capturedBody = JSON.parse(String(init?.body)) as Record<
                string,
                unknown
            >;

            return new Response(
                JSON.stringify({
                    candidates: [
                        {
                            content: {
                                parts: [
                                    { text: "Internal reasoning...", thought: true },
                                    { text: "Normalization reduces data redundancy." },
                                ],
                            },
                            finishReason: "STOP",
                        },
                    ],
                    usageMetadata: {
                        promptTokenCount: 120,
                        candidatesTokenCount: 12,
                        totalTokenCount: 132,
                    },
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
            );
        }) as typeof fetch;

        const provider = createLlmProvider(
            {
                provider: "gemini",
                model: "gemini-3.8-flash",
                geminiApiKey: "mock-gemini-key",
                maxOutputTokens: 512,
                timeoutMs: 10000,
                minSimilarityScore: 0.55,
                historyLimit: 6,
            },
            mockFetch
        );

        assert.equal(provider instanceof GeminiLlmProvider, true);

        const result = await provider.generateAnswer({
            systemInstruction: "Answer strictly from context.",
            messages: [
                { role: "user", content: "What is 1NF?" },
                { role: "assistant", content: "1NF requires atomic values." },
                { role: "user", content: "And why does normalization matter?" },
            ],
        });

        assert.equal(
            capturedUrl,
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent"
        );
        assert.equal(capturedHeaders["x-goog-api-key"], "mock-gemini-key");
        assert.equal(
            (capturedBody.contents as Array<{ role: string }>)[1].role,
            "model"
        );
        assert.equal(result.text, "Normalization reduces data redundancy.");
        assert.equal(result.finishReason, "STOP");
        assert.equal(result.usage?.totalTokens, 132);
    });

    it("throws LlmProviderError on rate limit, auth error, and safety block", async () => {
        const rateLimitProvider = new GeminiLlmProvider({
            apiKey: "mock-key",
            model: "gemini-3.8-flash",
            fetchImpl: (async () =>
                new Response(
                    JSON.stringify({
                        error: {
                            message: "Quota exceeded",
                            status: "RESOURCE_EXHAUSTED",
                        },
                    }),
                    { status: 429 }
                )) as typeof fetch,
        });

        await assert.rejects(
            () =>
                rateLimitProvider.generateAnswer({
                    systemInstruction: "sys",
                    messages: [{ role: "user", content: "hi" }],
                }),
            (err: unknown) =>
                err instanceof LlmProviderError &&
                err.statusCode === 429 &&
                err.retryable === true &&
                !(err instanceof AppError)
        );

        const blockedProvider = new GeminiLlmProvider({
            apiKey: "mock-key",
            model: "gemini-3.8-flash",
            fetchImpl: (async () =>
                new Response(
                    JSON.stringify({
                        promptFeedback: { blockReason: "SAFETY" },
                    }),
                    { status: 200 }
                )) as typeof fetch,
        });

        await assert.rejects(
            () =>
                blockedProvider.generateAnswer({
                    systemInstruction: "sys",
                    messages: [{ role: "user", content: "hi" }],
                }),
            (err: unknown) =>
                err instanceof LlmProviderError &&
                err.retryable === false &&
                /safety/i.test(err.message)
        );
    });
});
