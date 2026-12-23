import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
    getEmbeddingConfig,
    requireGeminiApiKey,
} from "../src/config/embedding.config.js";
import { createEmbeddingProvider } from "../src/services/embedding/embeddingProvider.factory.js";
import {
    EmbeddingProviderError,
    IEmbeddingProvider,
} from "../src/services/embedding/embeddingProvider.interface.js";
import { GeminiEmbeddingProvider } from "../src/services/embedding/geminiEmbedding.provider.js";
import { EmbeddingService } from "../src/services/embedding/embedding.service.js";
import AppError from "../src/utils/AppError.js";

describe("Phase E1-E2: Embedding Architecture & Generation Service (Mocked Provider)", () => {
    const originalEnv = { ...process.env };

    afterEach(() => {
        process.env = { ...originalEnv };
    });

    it("loads default embedding config and validates invalid configuration", () => {
        delete process.env.EMBEDDING_PROVIDER;
        delete process.env.EMBEDDING_MODEL;
        delete process.env.EMBEDDING_DIMENSIONS;
        delete process.env.GEMINI_API_KEY;
        delete process.env.ATLAS_VECTOR_INDEX_NAME;

        const defaults = getEmbeddingConfig();
        assert.equal(defaults.provider, "gemini");
        assert.equal(defaults.model, "gemini-embedding-001");
        assert.equal(defaults.dimensions, 768);
        assert.equal(defaults.atlasVectorIndexName, "document_chunks_vector_index");
        assert.throws(
            () => requireGeminiApiKey(defaults),
            (err: unknown) =>
                err instanceof AppError &&
                err.statusCode === 500 &&
                /GEMINI_API_KEY/.test(err.message)
        );

        process.env.EMBEDDING_PROVIDER = "unknown-provider";
        assert.throws(() => getEmbeddingConfig(), /Unsupported EMBEDDING_PROVIDER/);

        process.env.EMBEDDING_PROVIDER = "gemini";
        process.env.EMBEDDING_DIMENSIONS = "-10";
        assert.throws(() => getEmbeddingConfig(), /EMBEDDING_DIMENSIONS/);
    });

    it("GeminiEmbeddingProvider calls REST API with header key, taskType, and outputDimensionality", async () => {
        const requests: Array<{ url: string; headers: HeadersInit; body: Record<string, unknown> }> = [];

        const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = input.toString();
            const parsedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
            requests.push({
                url,
                headers: init?.headers ?? {},
                body: parsedBody,
            });

            if (url.endsWith(":embedContent")) {
                return new Response(
                    JSON.stringify({
                        embedding: { values: new Array(768).fill(0.15) },
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } }
                );
            }

            const batchReqs = parsedBody.requests as unknown[];
            return new Response(
                JSON.stringify({
                    embeddings: batchReqs.map(() => ({
                        values: new Array(768).fill(0.25),
                    })),
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
            );
        }) as typeof fetch;

        const provider = createEmbeddingProvider(
            {
                provider: "gemini",
                model: "gemini-embedding-001",
                dimensions: 768,
                geminiApiKey: "mock-test-key",
                atlasVectorIndexName: "document_chunks_vector_index",
                batchSize: 50,
                timeoutMs: 5000,
            },
            mockFetch
        );

        assert.equal(provider instanceof GeminiEmbeddingProvider, true);

        const single = await provider.embedText("नेपाली र English अध्ययन सामग्री", {
            taskType: "RETRIEVAL_QUERY",
        });
        assert.equal(single.length, 768);
        assert.equal(
            requests[0].url,
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent"
        );
        assert.equal(
            (requests[0].headers as Record<string, string>)["x-goog-api-key"],
            "mock-test-key"
        );
        assert.equal(requests[0].body.outputDimensionality, 768);
        assert.equal(requests[0].body.taskType, "RETRIEVAL_QUERY");

        const batch = await provider.embedBatch(["Chunk 1", "Chunk 2"], {
            taskType: "RETRIEVAL_DOCUMENT",
            title: "notes.pdf",
        });
        assert.equal(batch.length, 2);
        assert.equal(
            requests[1].url.endsWith(":batchEmbedContents"),
            true
        );
    });

    it("keeps EmbeddingProviderError separate on HTTP errors and rate limits", async () => {
        const rateLimitFetch = (async () =>
            new Response(
                JSON.stringify({
                    error: { message: "Quota exceeded", status: "RESOURCE_EXHAUSTED" },
                }),
                { status: 429 }
            )) as typeof fetch;

        const provider = new GeminiEmbeddingProvider({
            apiKey: "mock-key",
            model: "gemini-embedding-001",
            dimensions: 768,
            fetchImpl: rateLimitFetch,
        });

        await assert.rejects(
            () => provider.embedText("hello"),
            (err: unknown) =>
                err instanceof EmbeddingProviderError &&
                err.statusCode === 429 &&
                err.retryable === true &&
                !(err instanceof AppError)
        );
    });

    it("rejects empty text and dimension mismatches in EmbeddingService", async () => {
        const badDimensionProvider: IEmbeddingProvider = {
            providerName: "gemini",
            modelName: "gemini-embedding-001",
            dimensions: 768,
            embedText: async () => [0.1, 0.2, 0.3], // Wrong length (3 instead of 768)
            embedBatch: async () => [[0.1, 0.2, 0.3]],
        };

        const service = new EmbeddingService({
            provider: badDimensionProvider,
            baseDelayMs: 0,
        });

        await assert.rejects(
            () => service.generateEmbedding("   "),
            (err: unknown) => err instanceof AppError && err.statusCode === 400
        );

        await assert.rejects(
            () => service.generateEmbedding("Valid question"),
            (err: unknown) =>
                err instanceof AppError &&
                err.statusCode === 502 &&
                /dimension mismatch/i.test(err.message)
        );
    });

    it("retries transient rate limits, splits batches safely, and skips already-embedded chunks", async () => {
        let singleAttempts = 0;
        const batchCalls: string[][] = [];

        const mockProvider: IEmbeddingProvider = {
            providerName: "gemini",
            modelName: "gemini-embedding-001",
            dimensions: 768,
            embedText: async () => {
                singleAttempts += 1;
                if (singleAttempts < 2) {
                    throw new EmbeddingProviderError("Rate limit", {
                        provider: "gemini",
                        statusCode: 429,
                        retryable: true,
                    });
                }
                return new Array(768).fill(0.5);
            },
            embedBatch: async (texts: string[]) => {
                batchCalls.push(texts);
                return texts.map((_, idx) => new Array(768).fill(0.1 * (idx + 1)));
            },
        };

        const service = new EmbeddingService({
            provider: mockProvider,
            batchSize: 2,
            maxRetries: 2,
            baseDelayMs: 0,
        });

        // Transient 429 succeeds on retry
        const retried = await service.generateEmbedding("Retry test");
        assert.equal(singleAttempts, 2);
        assert.equal(retried.embedding.length, 768);

        // Batch of 5 texts splits into [2, 2, 1]
        const batchResult = await service.generateBatchEmbeddings([
            "t1",
            "t2",
            "t3",
            "t4",
            "t5",
        ]);
        assert.equal(batchResult.embeddings.length, 5);
        assert.deepEqual(
            batchCalls.map((b) => b.length),
            [2, 2, 1]
        );

        // embedMissingChunks skips chunk 0 (already valid & current) and only embeds chunk 1
        batchCalls.length = 0;
        const existingVector = new Array(768).fill(0.9);
        const mixed = await service.embedMissingChunks([
            {
                text: "Already embedded chunk",
                embedding: existingVector,
                embeddingModel: "gemini-embedding-001",
                embeddingDimensions: 768,
            },
            {
                text: "Needs embedding chunk",
                embedding: [],
                embeddingModel: null,
                embeddingDimensions: null,
            },
        ]);

        assert.equal(batchCalls.length, 1);
        assert.deepEqual(batchCalls[0], ["Needs embedding chunk"]);
        assert.equal(mixed[0].regenerated, false);
        assert.deepEqual(mixed[0].embedding, existingVector);
        assert.equal(mixed[1].regenerated, true);
        assert.equal(mixed[1].embedding.length, 768);
    });

    it("surfaces 429 after retries are exhausted and 502 on auth errors", async () => {
        const alwaysRateLimited: IEmbeddingProvider = {
            providerName: "gemini",
            modelName: "gemini-embedding-001",
            dimensions: 768,
            embedText: async () => {
                throw new EmbeddingProviderError("Too many requests", {
                    provider: "gemini",
                    statusCode: 429,
                    retryable: true,
                });
            },
            embedBatch: async () => {
                throw new EmbeddingProviderError("Unauthorized", {
                    provider: "gemini",
                    statusCode: 401,
                    retryable: false,
                });
            },
        };

        const service = new EmbeddingService({
            provider: alwaysRateLimited,
            maxRetries: 1,
            baseDelayMs: 0,
        });

        await assert.rejects(
            () => service.generateEmbedding("Query"),
            (err: unknown) => err instanceof AppError && err.statusCode === 429
        );

        await assert.rejects(
            () => service.generateBatchEmbeddings(["Chunk"]),
            (err: unknown) => err instanceof AppError && err.statusCode === 502
        );
    });
});
