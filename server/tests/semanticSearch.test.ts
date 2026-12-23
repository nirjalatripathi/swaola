import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import app from "../src/app.js";
import User from "../src/models/User.js";
import Workspace from "../src/models/Workspace.js";
import DocumentModel from "../src/models/Document.js";
import DocumentChunk from "../src/models/DocumentChunk.js";
import { EmbeddingService } from "../src/services/embedding/embedding.service.js";
import { IEmbeddingProvider } from "../src/services/embedding/embeddingProvider.interface.js";
import { semanticSearch } from "../src/services/semanticSearch.service.js";
import { semanticSearchSchema } from "../src/validators/search.validation.js";
import AppError from "../src/utils/AppError.js";

describe("Phase E5-E6: Semantic Retrieval & Search API (Mocked Atlas & Provider)", () => {
    let server: http.Server;
    let baseUrl: string;
    const originalJwtSecret = process.env.JWT_SECRET;
    const originalGeminiKey = process.env.GEMINI_API_KEY;
    const originalFetch = globalThis.fetch;
    const originalUserFindById = User.findById;
    const originalWorkspaceFindById = Workspace.findById;
    const originalDocFindById = DocumentModel.findById;
    const originalChunkAggregate = DocumentChunk.aggregate;

    const ownerId = new mongoose.Types.ObjectId();
    const otherUserId = new mongoose.Types.ObjectId();
    const workspaceId = new mongoose.Types.ObjectId();
    const otherWorkspaceId = new mongoose.Types.ObjectId();
    const documentId = new mongoose.Types.ObjectId();
    let ownerToken = "";

    before(async () => {
        process.env.JWT_SECRET = "test-secret-for-semantic-search";
        ownerToken = jwt.sign(
            { userId: ownerId.toString(), tokenVersion: 0 },
            process.env.JWT_SECRET
        );

        server = app.listen(0);
        await new Promise<void>((resolve) => {
            server.once("listening", () => resolve());
        });
        const address = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${address.port}`;
    });

    afterEach(() => {
        process.env.GEMINI_API_KEY = originalGeminiKey;
        globalThis.fetch = originalFetch;
        User.findById = originalUserFindById;
        Workspace.findById = originalWorkspaceFindById;
        DocumentModel.findById = originalDocFindById;
        DocumentChunk.aggregate = originalChunkAggregate;
    });

    after(async () => {
        process.env.JWT_SECRET = originalJwtSecret;
        await new Promise<void>((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
        });
    });

    const mockAuthAndOwnedWorkspace = () => {
        User.findById = (() => ({
            select: async () => ({ _id: ownerId, tokenVersion: 0 }),
        })) as unknown as typeof User.findById;

        Workspace.findById = (async (id: string) => {
            if (id === workspaceId.toString()) {
                return { _id: workspaceId, ownerId, name: "Database Systems" };
            }
            if (id === otherWorkspaceId.toString()) {
                return {
                    _id: otherWorkspaceId,
                    ownerId: otherUserId,
                    name: "Someone Else's Workspace",
                };
            }
            return null;
        }) as unknown as typeof Workspace.findById;
    };

    const createMockEmbedder = (): EmbeddingService => {
        const provider: IEmbeddingProvider = {
            providerName: "gemini",
            modelName: "gemini-embedding-001",
            dimensions: 768,
            embedText: async () => new Array(768).fill(0.42),
            embedBatch: async (texts) =>
                texts.map(() => new Array(768).fill(0.42)),
        };
        return new EmbeddingService({ provider, baseDelayMs: 0 });
    };

    it("validates semanticSearchSchema query, documentId, and topK bounds", () => {
        assert.equal(semanticSearchSchema.safeParse({ query: "   " }).success, false);
        assert.equal(
            semanticSearchSchema.safeParse({
                query: "What is normalization?",
                documentId: "invalid-id",
            }).success,
            false
        );
        assert.equal(
            semanticSearchSchema.safeParse({
                query: "What is normalization?",
                topK: 50,
            }).success,
            false
        );

        const valid = semanticSearchSchema.safeParse({
            query: "  Explain B-trees  ",
            documentId: documentId.toString(),
            topK: "7",
        });
        assert.equal(valid.success, true);
        if (valid.success) {
            assert.equal(valid.data.query, "Explain B-trees");
            assert.equal(valid.data.topK, 7);
        }
    });

    it("builds Atlas $vectorSearch pipeline with ownerId/workspaceId/documentId filters and returns citations", async () => {
        mockAuthAndOwnedWorkspace();
        DocumentModel.findById = (async () => ({
            _id: documentId,
            workspaceId,
            ownerId,
            originalName: "dbms-notes.pdf",
        })) as unknown as typeof DocumentModel.findById;

        let capturedPipeline: Array<Record<string, unknown>> = [];
        const chunkId = new mongoose.Types.ObjectId();

        DocumentChunk.aggregate = (async (pipeline: Array<Record<string, unknown>>) => {
            capturedPipeline = pipeline;
            return [
                {
                    _id: chunkId,
                    documentId,
                    documentName: "dbms-notes.pdf",
                    workspaceId,
                    pageNumber: 4,
                    chunkIndex: 2,
                    text: "Third normal form removes transitive dependencies.",
                    score: 0.912,
                },
            ];
        }) as unknown as typeof DocumentChunk.aggregate;

        const response = await semanticSearch(
            {
                workspaceId: workspaceId.toString(),
                ownerId: ownerId.toString(),
                query: "What is 3NF?",
                documentId: documentId.toString(),
                topK: 3,
            },
            {
                embeddingService: createMockEmbedder(),
                vectorIndexName: "document_chunks_vector_index",
            }
        );

        const vectorStage = capturedPipeline[0].$vectorSearch as {
            index: string;
            path: string;
            queryVector: number[];
            limit: number;
            filter: Record<string, mongoose.Types.ObjectId>;
        };

        assert.equal(vectorStage.index, "document_chunks_vector_index");
        assert.equal(vectorStage.path, "embedding");
        assert.equal(vectorStage.queryVector.length, 768);
        assert.equal(vectorStage.limit, 3);
        assert.equal(vectorStage.filter.ownerId.toString(), ownerId.toString());
        assert.equal(
            vectorStage.filter.workspaceId.toString(),
            workspaceId.toString()
        );
        assert.equal(
            vectorStage.filter.documentId.toString(),
            documentId.toString()
        );

        assert.equal(response.total, 1);
        assert.deepEqual(response.results[0], {
            chunkId: chunkId.toString(),
            documentId: documentId.toString(),
            documentName: "dbms-notes.pdf",
            workspaceId: workspaceId.toString(),
            pageNumber: 4,
            chunkIndex: 2,
            text: "Third normal form removes transitive dependencies.",
            score: 0.912,
        });
    });

    it("handles empty results and missing Atlas Vector Search index clearly", async () => {
        mockAuthAndOwnedWorkspace();

        DocumentChunk.aggregate = (async () => []) as unknown as typeof DocumentChunk.aggregate;
        const emptyRes = await semanticSearch(
            {
                workspaceId: workspaceId.toString(),
                ownerId: ownerId.toString(),
                query: "Unrelated topic",
            },
            { embeddingService: createMockEmbedder() }
        );
        assert.equal(emptyRes.total, 0);
        assert.deepEqual(emptyRes.results, []);

        DocumentChunk.aggregate = (async () => {
            const err = new Error(
                "PlanExecutor error during aggregation :: caused by :: $vectorSearch index not found"
            ) as Error & { codeName: string };
            err.codeName = "IndexNotFound";
            throw err;
        }) as unknown as typeof DocumentChunk.aggregate;

        await assert.rejects(
            () =>
                semanticSearch(
                    {
                        workspaceId: workspaceId.toString(),
                        ownerId: ownerId.toString(),
                        query: "Normalization",
                    },
                    { embeddingService: createMockEmbedder() }
                ),
            (err: unknown) =>
                err instanceof AppError &&
                err.statusCode === 503 &&
                /Atlas Vector Search index/i.test(err.message)
        );
    });

    it("enforces auth, workspace ownership, and document ownership on POST /api/workspaces/:id/search", async () => {
        // Missing auth -> 401
        const unauthRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/search`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ query: "Hello" }),
            }
        );
        assert.equal(unauthRes.status, 401);

        mockAuthAndOwnedWorkspace();

        // Invalid input -> 400
        const badBodyRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/search`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({ query: "" }),
            }
        );
        assert.equal(badBodyRes.status, 400);

        // Foreign workspace -> 403
        const foreignWsRes = await fetch(
            `${baseUrl}/api/workspaces/${otherWorkspaceId.toString()}/search`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({ query: "Test query" }),
            }
        );
        assert.equal(foreignWsRes.status, 403);

        // Foreign document -> 403
        DocumentModel.findById = (async () => ({
            _id: documentId,
            workspaceId,
            ownerId: otherUserId,
        })) as unknown as typeof DocumentModel.findById;

        const foreignDocRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/search`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({
                    query: "Test query",
                    documentId: documentId.toString(),
                }),
            }
        );
        assert.equal(foreignDocRes.status, 403);

        // Successful HTTP search with mocked Gemini fetch and mocked aggregate
        process.env.GEMINI_API_KEY = "mock-gemini-key";
        globalThis.fetch = (async (input, init) => {
            const url = typeof input === "string" ? input : input.toString();
            if (url.includes("generativelanguage.googleapis.com")) {
                return new Response(
                    JSON.stringify({
                        embedding: { values: new Array(768).fill(0.33) },
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } }
                );
            }
            return originalFetch(input, init);
        }) as typeof fetch;

        DocumentModel.findById = (async () => ({
            _id: documentId,
            workspaceId,
            ownerId,
            originalName: "os-chapter2.pdf",
        })) as unknown as typeof DocumentModel.findById;

        DocumentChunk.aggregate = (async () => [
            {
                _id: new mongoose.Types.ObjectId(),
                documentId,
                documentName: "os-chapter2.pdf",
                workspaceId,
                pageNumber: 7,
                chunkIndex: 1,
                text: "A deadlock occurs when four Coffman conditions hold.",
                score: 0.89,
            },
        ]) as unknown as typeof DocumentChunk.aggregate;

        const okRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/search`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({
                    query: "Explain deadlock conditions",
                    documentId: documentId.toString(),
                    topK: 4,
                }),
            }
        );
        assert.equal(okRes.status, 200);
        const okBody = (await okRes.json()) as {
            success: boolean;
            total: number;
            results: Array<{ pageNumber: number; documentName: string; score: number }>;
        };
        assert.equal(okBody.success, true);
        assert.equal(okBody.total, 1);
        assert.equal(okBody.results[0].pageNumber, 7);
        assert.equal(okBody.results[0].documentName, "os-chapter2.pdf");
        assert.equal(okBody.results[0].score, 0.89);
    });
});
