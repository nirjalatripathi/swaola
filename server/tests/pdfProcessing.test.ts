import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import app from "../src/app.js";
import User from "../src/models/User.js";
import DocumentModel from "../src/models/Document.js";
import DocumentChunk from "../src/models/DocumentChunk.js";
import {
    LocalStorageService,
    storageService,
} from "../src/services/storage.service.js";
import { extractTextFromPdfBuffer } from "../src/services/pdfExtraction.service.js";
import { processDocument } from "../src/services/pdfProcessing.service.js";
import { EmbeddingService } from "../src/services/embedding/embedding.service.js";
import { IEmbeddingProvider } from "../src/services/embedding/embeddingProvider.interface.js";
import { chunkExtractedPages } from "../src/utils/textChunker.js";

// Build a valid multi-page PDF buffer with exact xref byte offsets
const buildMinimalPdf = (pageTexts: string[]): Buffer => {
    const objects: string[] = [];
    const pageObjNums: number[] = [];

    // 1: Catalog, 2: Pages, 3: Font
    objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    objects.push(""); // Placeholder for Pages object
    objects.push(
        "3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"
    );

    for (let i = 0; i < pageTexts.length; i++) {
        const pageObjNum = 4 + i * 2;
        const contentObjNum = 5 + i * 2;
        pageObjNums.push(pageObjNum);

        const escaped = pageTexts[i]
            .replace(/\\/g, "\\\\")
            .replace(/\(/g, "\\(")
            .replace(/\)/g, "\\)");
        const streamBody = escaped
            ? `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET\n`
            : "";

        objects.push(
            `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`
        );
        objects.push(
            `${contentObjNum} 0 obj\n<< /Length ${Buffer.byteLength(streamBody, "ascii")} >>\nstream\n${streamBody}endstream\nendobj\n`
        );
    }

    const kidsList = pageObjNums.map((num) => `${num} 0 R`).join(" ");
    objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${kidsList}] /Count ${pageObjNums.length} >>\nendobj\n`;

    let pdfContent = "%PDF-1.4\n";
    const offsets: number[] = [0];

    for (const obj of objects) {
        offsets.push(Buffer.byteLength(pdfContent, "ascii"));
        pdfContent += obj;
    }

    const xrefOffset = Buffer.byteLength(pdfContent, "ascii");
    pdfContent += `xref\n0 ${offsets.length}\n`;
    pdfContent += "0000000000 65535 f \n";
    for (let i = 1; i < offsets.length; i++) {
        pdfContent += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }

    pdfContent += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    return Buffer.from(pdfContent, "ascii");
};

describe("Phase D: PDF Extraction & Chunking", () => {
    let server: http.Server;
    let baseUrl: string;
    let tempUploadDir: string;
    const originalJwtSecret = process.env.JWT_SECRET;
    const originalGeminiKey = process.env.GEMINI_API_KEY;
    const originalUserFindById = User.findById;
    const originalDocFindById = DocumentModel.findById;
    const originalChunkFind = DocumentChunk.find;
    const originalChunkDeleteMany = DocumentChunk.deleteMany;
    const originalChunkInsertMany = DocumentChunk.insertMany;
    const originalChunkBulkWrite = DocumentChunk.bulkWrite;
    const originalChunkCount = DocumentChunk.countDocuments;
    const originalReadFile = storageService.readFile;

    before(async () => {
        process.env.JWT_SECRET = "test-secret-key-for-pdf-processing-tests";
        tempUploadDir = await fs.mkdtemp(
            path.join(os.tmpdir(), "swaola-pdf-proc-")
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
        User.findById = originalUserFindById;
        DocumentModel.findById = originalDocFindById;
        DocumentChunk.find = originalChunkFind;
        DocumentChunk.deleteMany = originalChunkDeleteMany;
        DocumentChunk.insertMany = originalChunkInsertMany;
        DocumentChunk.bulkWrite = originalChunkBulkWrite;
        DocumentChunk.countDocuments = originalChunkCount;
        storageService.readFile = originalReadFile;
    });

    after(async () => {
        process.env.JWT_SECRET = originalJwtSecret;
        await fs.rm(tempUploadDir, { recursive: true, force: true });
        await new Promise<void>((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
        });
    });

    it("extracts text per page while preserving original page numbers", async () => {
        const pdfBuffer = buildMinimalPdf([
            "Page one covers operating system processes and threads.",
            "Page two explains virtual memory and paging tables.",
        ]);

        const extracted = await extractTextFromPdfBuffer(pdfBuffer);
        assert.equal(extracted.pageCount, 2);
        assert.equal(extracted.pages.length, 2);
        assert.equal(extracted.pages[0].pageNumber, 1);
        assert.match(extracted.pages[0].text, /operating system processes/i);
        assert.equal(extracted.pages[1].pageNumber, 2);
        assert.match(extracted.pages[1].text, /virtual memory/i);
    });

    it("rejects empty (no text) and corrupted PDFs cleanly", async () => {
        const blankPdf = buildMinimalPdf(["", "   "]);
        await assert.rejects(
            () => extractTextFromPdfBuffer(blankPdf),
            /no extractable text/i
        );

        const corruptPdf = Buffer.from("%PDF-1.4\n%%%corrupted_data%%%", "ascii");
        await assert.rejects(
            () => extractTextFromPdfBuffer(corruptPdf),
            /Unable to read PDF file/i
        );
    });

    it("chunks extracted pages with overlap while preserving pageNumber and sequential chunkIndex", () => {
        const longPage1 = Array.from(
            { length: 12 },
            (_, idx) => `Sentence ${idx + 1} on page one explains database normalization.`
        ).join(" ");
        const page2 = "Short summary on page two about B-tree indexes.";

        const chunks = chunkExtractedPages(
            [
                { pageNumber: 1, text: longPage1 },
                { pageNumber: 2, text: page2 },
            ],
            { chunkSize: 180, chunkOverlap: 30 }
        );

        assert.equal(chunks.length > 2, true);
        chunks.forEach((chunk, index) => {
            assert.equal(chunk.chunkIndex, index);
            assert.equal(chunk.text.length > 0, true);
        });

        const pageOneChunks = chunks.filter((c) => c.pageNumber === 1);
        const pageTwoChunks = chunks.filter((c) => c.pageNumber === 2);
        assert.equal(pageOneChunks.length >= 2, true);
        assert.equal(pageTwoChunks.length, 1);
        assert.match(pageTwoChunks[0].text, /B-tree indexes/);
    });

    it("processes a stored PDF, persists chunks, prevents duplicate processing, and records failed status on bad PDF", async () => {
        const localStore = new LocalStorageService(tempUploadDir);
        const ownerId = new mongoose.Types.ObjectId();
        const workspaceId = new mongoose.Types.ObjectId();
        const docId = new mongoose.Types.ObjectId();

        const validPdf = buildMinimalPdf([
            "Discrete mathematics induction proof.",
            "Graph theory shortest path algorithms.",
        ]);
        const { storageKey } = await localStore.saveFile({
            buffer: validPdf,
            ownerId: ownerId.toString(),
            workspaceId: workspaceId.toString(),
        });

        const fakeDoc = {
            _id: docId,
            workspaceId,
            ownerId,
            originalName: "math-notes.pdf",
            storageKey,
            mimeType: "application/pdf",
            fileSize: validPdf.length,
            status: "uploaded" as "uploaded" | "processing" | "completed" | "failed",
            pageCount: 0,
            errorMessage: null as string | null,
            createdAt: new Date(),
            updatedAt: new Date(),
            save: async () => fakeDoc,
        };

        let storedChunks: Array<Record<string, unknown>> = [];
        DocumentModel.findById = (async () => fakeDoc) as unknown as typeof DocumentModel.findById;
        DocumentChunk.deleteMany = (async () => {
            storedChunks = [];
            return { deletedCount: 0 };
        }) as unknown as typeof DocumentChunk.deleteMany;
        DocumentChunk.insertMany = (async (docs: Array<Record<string, unknown>>) => {
            storedChunks = docs.map((d) => ({ ...d }));
            return storedChunks;
        }) as unknown as typeof DocumentChunk.insertMany;
        DocumentChunk.bulkWrite = (async (
            ops: Array<{
                updateOne: {
                    filter: { chunkIndex: number };
                    update: { $set: Record<string, unknown> };
                };
            }>
        ) => {
            for (const op of ops) {
                const target = storedChunks.find(
                    (c) => c.chunkIndex === op.updateOne.filter.chunkIndex
                );
                if (target) {
                    Object.assign(target, op.updateOne.update.$set);
                }
            }
            return { modifiedCount: ops.length };
        }) as unknown as typeof DocumentChunk.bulkWrite;
        DocumentChunk.find = (() => ({
            sort: async () => storedChunks,
        })) as unknown as typeof DocumentChunk.find;

        const createMockEmbeddingService = () => {
            const mockProvider: IEmbeddingProvider = {
                providerName: "gemini",
                modelName: "gemini-embedding-001",
                dimensions: 768,
                embedText: async () => new Array(768).fill(0.1),
                embedBatch: async (texts: string[]) =>
                    texts.map((_, i) => new Array(768).fill(0.1 + i * 0.01)),
            };
            return new EmbeddingService({ provider: mockProvider, baseDelayMs: 0 });
        };

        const result = await processDocument(docId.toString(), ownerId.toString(), {
            storage: localStore,
            embeddingService: createMockEmbeddingService(),
        });

        assert.equal(result.document.status, "completed");
        assert.equal(result.document.pageCount, 2);
        assert.equal(result.document.embeddingModel, "gemini-embedding-001");
        assert.equal(result.document.embeddingDimensions, 768);
        assert.equal(result.chunkCount, 2);
        assert.equal(storedChunks.length, 2);
        assert.equal(storedChunks[0].pageNumber, 1);
        assert.equal(storedChunks[1].pageNumber, 2);
        assert.equal(storedChunks[0].documentId, docId);
        assert.equal(storedChunks[0].workspaceId, workspaceId);
        assert.equal(storedChunks[0].ownerId, ownerId);
        assert.equal(
            (storedChunks[0].embedding as number[]).length,
            768
        );
        assert.equal(storedChunks[0].embeddingModel, "gemini-embedding-001");

        // Reprocessing an already completed document is prevented without force
        await assert.rejects(
            () =>
                processDocument(docId.toString(), ownerId.toString(), {
                    storage: localStore,
                    embeddingService: createMockEmbeddingService(),
                }),
            /already been processed/i
        );

        // Failed PDF marks status as "failed" with errorMessage
        const emptyPdf = buildMinimalPdf(["   "]);
        const emptyUpload = await localStore.saveFile({
            buffer: emptyPdf,
            ownerId: ownerId.toString(),
            workspaceId: workspaceId.toString(),
        });
        fakeDoc.status = "uploaded";
        fakeDoc.storageKey = emptyUpload.storageKey;

        await assert.rejects(
            () =>
                processDocument(docId.toString(), ownerId.toString(), {
                    storage: localStore,
                    embeddingService: createMockEmbeddingService(),
                }),
            /no extractable text/i
        );
        assert.equal(fakeDoc.status, "failed");
        assert.match(fakeDoc.errorMessage ?? "", /no extractable text/i);
    });

    it("handles partial embedding failure safely and reuses already-embedded chunks on retry", async () => {
        const localStore = new LocalStorageService(tempUploadDir);
        const ownerId = new mongoose.Types.ObjectId();
        const workspaceId = new mongoose.Types.ObjectId();
        const docId = new mongoose.Types.ObjectId();

        const twoPagePdf = buildMinimalPdf([
            "Page one text about CPU scheduling.",
            "Page two text about memory paging.",
        ]);
        const { storageKey } = await localStore.saveFile({
            buffer: twoPagePdf,
            ownerId: ownerId.toString(),
            workspaceId: workspaceId.toString(),
        });

        const fakeDoc = {
            _id: docId,
            workspaceId,
            ownerId,
            originalName: "os-retry.pdf",
            storageKey,
            mimeType: "application/pdf",
            fileSize: twoPagePdf.length,
            status: "uploaded" as "uploaded" | "processing" | "completed" | "failed",
            pageCount: 0,
            errorMessage: null as string | null,
            embeddingModel: null as string | null,
            embeddingDimensions: null as number | null,
            createdAt: new Date(),
            updatedAt: new Date(),
            save: async () => fakeDoc,
        };

        let storedChunks: Array<Record<string, unknown>> = [];
        DocumentModel.findById = (async () => fakeDoc) as unknown as typeof DocumentModel.findById;
        DocumentChunk.deleteMany = (async () => {
            storedChunks = [];
            return { deletedCount: 0 };
        }) as unknown as typeof DocumentChunk.deleteMany;
        DocumentChunk.insertMany = (async (docs: Array<Record<string, unknown>>) => {
            storedChunks = docs.map((d) => ({ ...d }));
            return storedChunks;
        }) as unknown as typeof DocumentChunk.insertMany;
        DocumentChunk.bulkWrite = (async (
            ops: Array<{
                updateOne: {
                    filter: { chunkIndex: number };
                    update: { $set: Record<string, unknown> };
                };
            }>
        ) => {
            for (const op of ops) {
                const target = storedChunks.find(
                    (c) => c.chunkIndex === op.updateOne.filter.chunkIndex
                );
                if (target) {
                    Object.assign(target, op.updateOne.update.$set);
                }
            }
            return { modifiedCount: ops.length };
        }) as unknown as typeof DocumentChunk.bulkWrite;
        DocumentChunk.find = (() => ({
            sort: async () => storedChunks,
        })) as unknown as typeof DocumentChunk.find;

        const embeddedTexts: string[] = [];
        let shouldFailSecondBatch = true;

        const partialFailProvider: IEmbeddingProvider = {
            providerName: "gemini",
            modelName: "gemini-embedding-001",
            dimensions: 768,
            embedText: async () => new Array(768).fill(0.1),
            embedBatch: async (texts: string[]) => {
                embeddedTexts.push(...texts);
                if (shouldFailSecondBatch && embeddedTexts.length > 1) {
                    throw new Error("Simulated batch 2 failure");
                }
                return texts.map(() => new Array(768).fill(0.7));
            },
        };

        const embedder = new EmbeddingService({
            provider: partialFailProvider,
            batchSize: 1,
            maxRetries: 0,
            baseDelayMs: 0,
        });

        // First attempt fails on batch 2: document stays "failed", batch 1 chunk embedding is saved
        await assert.rejects(
            () =>
                processDocument(docId.toString(), ownerId.toString(), {
                    storage: localStore,
                    embeddingService: embedder,
                    batchSize: 1,
                }),
            /Embedding generation failed unexpectedly/
        );
        assert.equal(fakeDoc.status, "failed");
        assert.equal((storedChunks[0].embedding as number[]).length, 768);
        assert.equal((storedChunks[1].embedding as number[]).length, 0);

        // Retry succeeds and skips chunk 0 (only embeds chunk 1)
        embeddedTexts.length = 0;
        shouldFailSecondBatch = false;

        const retryResult = await processDocument(
            docId.toString(),
            ownerId.toString(),
            {
                storage: localStore,
                embeddingService: embedder,
                batchSize: 1,
            }
        );

        assert.equal(retryResult.document.status, "completed");
        assert.equal(embeddedTexts.length, 1);
        assert.match(embeddedTexts[0], /memory paging/i);
        assert.equal(storedChunks.length, 2);
        assert.equal((storedChunks[1].embedding as number[]).length, 768);
    });

    it("supports HTTP process and chunk-listing routes with ownership enforcement", async () => {
        const ownerId = new mongoose.Types.ObjectId();
        const otherId = new mongoose.Types.ObjectId();
        const workspaceId = new mongoose.Types.ObjectId();
        const docId = new mongoose.Types.ObjectId();
        const token = jwt.sign(
            { userId: ownerId.toString(), tokenVersion: 0 },
            process.env.JWT_SECRET!
        );

        User.findById = (() => ({
            select: async () => ({ _id: ownerId, tokenVersion: 0 }),
        })) as unknown as typeof User.findById;

        const pdfBytes = buildMinimalPdf(["HTTP endpoint page one content."]);
        storageService.readFile = async () => pdfBytes;
        process.env.GEMINI_API_KEY = "mock-gemini-key-for-http-test";
        const originalFetch = globalThis.fetch;
        globalThis.fetch = (async (input, init) => {
            const url = typeof input === "string" ? input : input.toString();
            if (url.includes("generativelanguage.googleapis.com")) {
                return new Response(
                    JSON.stringify({
                        embeddings: [{ values: new Array(768).fill(0.25) }],
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } }
                );
            }
            return originalFetch(input, init);
        }) as typeof fetch;

        const fakeDoc = {
            _id: docId,
            workspaceId,
            ownerId,
            originalName: "http-test.pdf",
            storageKey: "u/w/test.pdf",
            mimeType: "application/pdf",
            fileSize: pdfBytes.length,
            status: "uploaded" as "uploaded" | "processing" | "completed" | "failed",
            pageCount: 0,
            errorMessage: null as string | null,
            embeddingModel: null as string | null,
            embeddingDimensions: null as number | null,
            createdAt: new Date(),
            updatedAt: new Date(),
            save: async () => fakeDoc,
        };

        let storedHttpChunks: Array<Record<string, unknown>> = [];
        DocumentModel.findById = (async () => fakeDoc) as unknown as typeof DocumentModel.findById;
        DocumentChunk.deleteMany = (async () => {
            storedHttpChunks = [];
            return { deletedCount: 0 };
        }) as unknown as typeof DocumentChunk.deleteMany;
        DocumentChunk.insertMany = (async (docs: Array<Record<string, unknown>>) => {
            storedHttpChunks = docs.map((d) => ({ ...d }));
            return storedHttpChunks;
        }) as unknown as typeof DocumentChunk.insertMany;
        DocumentChunk.bulkWrite = (async (
            ops: Array<{
                updateOne: {
                    filter: { chunkIndex: number };
                    update: { $set: Record<string, unknown> };
                };
            }>
        ) => {
            for (const op of ops) {
                const target = storedHttpChunks.find(
                    (c) => c.chunkIndex === op.updateOne.filter.chunkIndex
                );
                if (target) {
                    Object.assign(target, op.updateOne.update.$set);
                }
            }
            return { modifiedCount: ops.length };
        }) as unknown as typeof DocumentChunk.bulkWrite;

        try {
            const procRes = await fetch(
                `${baseUrl}/api/documents/${docId.toString()}/process`,
                {
                    method: "POST",
                    headers: { Authorization: `Bearer ${token}` },
                }
            );
            assert.equal(procRes.status, 200);
            const procBody = (await procRes.json()) as {
                chunkCount: number;
                document: { status: string; pageCount: number };
            };
            assert.equal(procBody.document.status, "completed");
            assert.equal(procBody.document.pageCount, 1);
            assert.equal(procBody.chunkCount, 1);
        } finally {
            globalThis.fetch = originalFetch;
        }

        // Second process without force returns 409
        const dupProcRes = await fetch(
            `${baseUrl}/api/documents/${docId.toString()}/process`,
            {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` },
            }
        );
        assert.equal(dupProcRes.status, 409);

        // List chunks
        DocumentChunk.find = (() => ({
            select: () => ({
                sort: () => ({
                    skip: () => ({
                        limit: async () => [
                            {
                                _id: new mongoose.Types.ObjectId(),
                                documentId: docId,
                                workspaceId,
                                chunkIndex: 0,
                                pageNumber: 1,
                                text: "HTTP endpoint page one content.",
                                embeddingModel: "gemini-embedding-001",
                                embeddingDimensions: 768,
                                createdAt: new Date(),
                            },
                        ],
                    }),
                }),
            }),
        })) as unknown as typeof DocumentChunk.find;
        DocumentChunk.countDocuments = (async () => 1) as unknown as typeof DocumentChunk.countDocuments;

        const chunksRes = await fetch(
            `${baseUrl}/api/documents/${docId.toString()}/chunks?page=1&limit=10`,
            { headers: { Authorization: `Bearer ${token}` } }
        );
        assert.equal(chunksRes.status, 200);
        const chunksBody = (await chunksRes.json()) as {
            chunks: Array<{ pageNumber: number; text: string }>;
        };
        assert.equal(chunksBody.chunks.length, 1);
        assert.equal(chunksBody.chunks[0].pageNumber, 1);

        // Foreign user is blocked with 403
        fakeDoc.ownerId = otherId;
        const forbiddenRes = await fetch(
            `${baseUrl}/api/documents/${docId.toString()}/chunks`,
            { headers: { Authorization: `Bearer ${token}` } }
        );
        assert.equal(forbiddenRes.status, 403);
    });
});
