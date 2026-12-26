import { after, afterEach, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import app from "../src/app.js";
import BackgroundJob, { IBackgroundJob } from "../src/models/BackgroundJob.js";
import Conversation from "../src/models/Conversation.js";
import CoverageAudit from "../src/models/CoverageAudit.js";
import CoverageResult from "../src/models/CoverageResult.js";
import DocumentChunk from "../src/models/DocumentChunk.js";
import DocumentModel from "../src/models/Document.js";
import Message from "../src/models/Message.js";
import Syllabus from "../src/models/Syllabus.js";
import User from "../src/models/User.js";
import Workspace from "../src/models/Workspace.js";
import {
    createCoverageAudit,
    overrideCoverageResult,
    runCoverageAudit,
} from "../src/services/coverageAudit.service.js";
import { deleteDocument } from "../src/services/document.service.js";
import { semanticSearch } from "../src/services/semanticSearch.service.js";
import {
    EmbeddingService,
} from "../src/services/embedding/embedding.service.js";
import { IEmbeddingProvider } from "../src/services/embedding/embeddingProvider.interface.js";
import {
    cancelJob,
    enqueueJob,
    processNextQueuedJob,
    reclaimExpiredJobs,
} from "../src/services/jobQueue.service.js";
import { ILlmProvider } from "../src/services/llm/llmProvider.interface.js";
import { storageService } from "../src/services/storage.service.js";
import { deleteWorkspace } from "../src/services/workspace.service.js";
import AppError from "../src/utils/AppError.js";

describe("Coverage Audit Engine, Durable Job Queue, Evidence Verification & Cascades", () => {
    let server: http.Server;
    let baseUrl: string;
    const originalJwtSecret = process.env.JWT_SECRET;

    const originalUserFindById = User.findById;
    const originalWsFindById = Workspace.findById;
    const originalWsFindOneAndDelete = Workspace.findOneAndDelete;
    const originalSyllabusFindById = Syllabus.findById;
    const originalSyllabusFindOne = Syllabus.findOne;
    const originalSyllabusFind = Syllabus.find;
    const originalSyllabusDeleteMany = Syllabus.deleteMany;
    const originalDocFindById = DocumentModel.findById;
    const originalDocFind = DocumentModel.find;
    const originalDocFindOneAndDelete = DocumentModel.findOneAndDelete;
    const originalDocDeleteMany = DocumentModel.deleteMany;
    const originalChunkDeleteMany = DocumentChunk.deleteMany;
    const originalChunkAggregate = DocumentChunk.aggregate;
    const originalConvFind = Conversation.find;
    const originalConvDeleteMany = Conversation.deleteMany;
    const originalMsgDeleteMany = Message.deleteMany;
    const originalAuditFindOne = CoverageAudit.findOne;
    const originalAuditFindById = CoverageAudit.findById;
    const originalAuditCreate = CoverageAudit.create;
    const originalAuditUpdateMany = CoverageAudit.updateMany;
    const originalAuditFindOneAndUpdate = CoverageAudit.findOneAndUpdate;
    const originalAuditDeleteMany = CoverageAudit.deleteMany;
    const originalResultCreate = CoverageResult.create;
    const originalResultInsertMany = CoverageResult.insertMany;
    const originalResultFind = CoverageResult.find;
    const originalResultFindOne = CoverageResult.findOne;
    const originalResultDeleteMany = CoverageResult.deleteMany;
    const originalJobFindOne = BackgroundJob.findOne;
    const originalJobFindById = BackgroundJob.findById;
    const originalJobFind = BackgroundJob.find;
    const originalJobCreate = BackgroundJob.create;
    const originalJobFindOneAndUpdate = BackgroundJob.findOneAndUpdate;
    const originalJobFindByIdAndUpdate = BackgroundJob.findByIdAndUpdate;
    const originalJobDeleteMany = BackgroundJob.deleteMany;
    const originalDeleteFile = storageService.deleteFile;

    const ownerId = new mongoose.Types.ObjectId();
    const otherUserId = new mongoose.Types.ObjectId();
    const workspaceId = new mongoose.Types.ObjectId();
    const syllabusId = new mongoose.Types.ObjectId();
    const docId1 = new mongoose.Types.ObjectId();
    const docId2 = new mongoose.Types.ObjectId();
    let ownerToken = "";

    before(async () => {
        process.env.JWT_SECRET = "coverage-audit-test-secret";
        ownerToken = jwt.sign(
            { userId: ownerId.toString(), tokenVersion: 0 },
            process.env.JWT_SECRET
        );
        server = app.listen(0);
        await new Promise<void>((resolve) => server.once("listening", resolve));
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
    });

    after(async () => {
        process.env.JWT_SECRET = originalJwtSecret;
        await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    afterEach(() => {
        User.findById = originalUserFindById;
        Workspace.findById = originalWsFindById;
        Workspace.findOneAndDelete = originalWsFindOneAndDelete;
        Syllabus.findById = originalSyllabusFindById;
        Syllabus.findOne = originalSyllabusFindOne;
        Syllabus.find = originalSyllabusFind;
        Syllabus.deleteMany = originalSyllabusDeleteMany;
        DocumentModel.findById = originalDocFindById;
        DocumentModel.find = originalDocFind;
        DocumentModel.findOneAndDelete = originalDocFindOneAndDelete;
        DocumentModel.deleteMany = originalDocDeleteMany;
        DocumentChunk.deleteMany = originalChunkDeleteMany;
        DocumentChunk.aggregate = originalChunkAggregate;
        Conversation.find = originalConvFind;
        Conversation.deleteMany = originalConvDeleteMany;
        Message.deleteMany = originalMsgDeleteMany;
        CoverageAudit.findOne = originalAuditFindOne;
        CoverageAudit.findById = originalAuditFindById;
        CoverageAudit.create = originalAuditCreate;
        CoverageAudit.updateMany = originalAuditUpdateMany;
        CoverageAudit.findOneAndUpdate = originalAuditFindOneAndUpdate;
        CoverageAudit.deleteMany = originalAuditDeleteMany;
        CoverageResult.create = originalResultCreate;
        CoverageResult.insertMany = originalResultInsertMany;
        CoverageResult.find = originalResultFind;
        CoverageResult.findOne = originalResultFindOne;
        CoverageResult.deleteMany = originalResultDeleteMany;
        BackgroundJob.findOne = originalJobFindOne;
        BackgroundJob.findById = originalJobFindById;
        BackgroundJob.find = originalJobFind;
        BackgroundJob.create = originalJobCreate;
        BackgroundJob.findOneAndUpdate = originalJobFindOneAndUpdate;
        BackgroundJob.findByIdAndUpdate = originalJobFindByIdAndUpdate;
        BackgroundJob.deleteMany = originalJobDeleteMany;
        storageService.deleteFile = originalDeleteFile;
    });

    it("rejects audits for unconfirmed syllabi and unready documents, and builds inputHash for valid runs", async () => {
        Workspace.findById = (async () => ({
            _id: workspaceId,
            ownerId,
        })) as unknown as typeof Workspace.findById;

        // Draft syllabus rejected
        Syllabus.findById = (async () => ({
            _id: syllabusId,
            ownerId,
            workspaceId,
            title: "OS Syllabus",
            status: "draft",
            revision: 1,
            inputHash: "h1",
            units: [
                {
                    unitId: "u1",
                    title: "Processes",
                    order: 0,
                    topics: [{ topicId: "t1", title: "Threads", order: 0, subtopics: [] }],
                },
            ],
        })) as unknown as typeof Syllabus.findById;

        await assert.rejects(
            () =>
                createCoverageAudit(workspaceId.toString(), ownerId.toString(), {
                    syllabusId: syllabusId.toString(),
                }),
            /must be confirmed/i
        );

        // Confirmed syllabus with processing selected PDF -> rejected (400)
        Syllabus.findById = (async () => ({
            _id: syllabusId,
            ownerId,
            workspaceId,
            title: "OS Syllabus",
            status: "confirmed",
            revision: 2,
            inputHash: "h1",
            units: [
                {
                    unitId: "u1",
                    title: "Processes",
                    order: 0,
                    topics: [{ topicId: "t1", title: "Threads", order: 0, subtopics: [] }],
                },
            ],
        })) as unknown as typeof Syllabus.findById;

        DocumentModel.findById = (async () => ({
            _id: docId1,
            ownerId,
            workspaceId,
            originalName: "os-notes.pdf",
            status: "processing",
        })) as unknown as typeof DocumentModel.findById;

        await assert.rejects(
            () =>
                createCoverageAudit(workspaceId.toString(), ownerId.toString(), {
                    syllabusId: syllabusId.toString(),
                    documentIds: [docId1.toString()],
                }),
            /Only completed study documents/i
        );

        // Valid all_completed audit warns about skipped processing PDF and saves queued audit
        DocumentModel.find = (() => ({
            select: async () => [
                {
                    _id: docId1,
                    originalName: "ready-notes.pdf",
                    status: "completed",
                    updatedAt: new Date("2026-01-01T00:00:00Z"),
                    pageCount: 12,
                    embeddingModel: "gemini-embedding-001",
                },
                {
                    _id: docId2,
                    originalName: "still-processing.pdf",
                    status: "processing",
                    updatedAt: new Date("2026-01-02T00:00:00Z"),
                    pageCount: 0,
                    embeddingModel: null,
                },
            ],
        })) as unknown as typeof DocumentModel.find;

        CoverageAudit.findOne = (() => ({
            select: async () => null,
        })) as unknown as typeof CoverageAudit.findOne;

        const auditId = new mongoose.Types.ObjectId();
        CoverageAudit.create = (async (doc: Record<string, unknown>) => ({
            _id: auditId,
            ...doc,
            createdAt: new Date(),
            updatedAt: new Date(),
        })) as unknown as typeof CoverageAudit.create;

        const created = await createCoverageAudit(
            workspaceId.toString(),
            ownerId.toString(),
            { syllabusId: syllabusId.toString() }
        );

        assert.equal(created.audit.status, "queued");
        assert.equal(created.audit.documentSnapshots.length, 1);
        assert.equal(created.warnings.length, 1);
        assert.equal(created.audit.progress.totalTopics, 1);
    });

    it("evaluates all four coverage statuses, verifies stored chunkIds & pages, and prevents fabricated evidence", async () => {
        const auditId = new mongoose.Types.ObjectId();
        const verifiedChunkId1 = new mongoose.Types.ObjectId();
        const verifiedChunkId2 = new mongoose.Types.ObjectId();

        const auditDoc = {
            _id: auditId,
            ownerId,
            workspaceId,
            syllabusId,
            syllabusRevision: 1,
            syllabusTitle: "AI Course",
            syllabusInputHash: "sylhash",
            documentScope: "selected" as const,
            documentSnapshots: [
                {
                    documentId: docId1,
                    originalName: "ai-textbook.pdf",
                    documentUpdatedAt: new Date(),
                    pageCount: 25,
                    embeddingModel: "gemini-embedding-001",
                },
            ],
            inputHash: "audithash",
            status: "queued" as string,
            isStale: false,
            staleReason: null as string | null,
            errorMessage: null as string | null,
            jobId: null,
            progress: {
                processedTopics: 0,
                totalTopics: 4,
                percent: 0,
                currentTopicTitle: null as string | null,
            },
            summary: {
                totalTopics: 4,
                coveredCount: 0,
                partialCount: 0,
                missingCount: 0,
                notCheckedCount: 4,
                overriddenCount: 0,
                coveragePercentage: 0,
            },
            aiMetadata: {
                embeddingModel: null as string | null,
                llmModel: null as string | null,
                promptVersion: null as string | null,
            },
            startedAt: null as Date | null,
            completedAt: null as Date | null,
            cancelledAt: null as Date | null,
            createdAt: new Date(),
            updatedAt: new Date(),
            save: async () => auditDoc,
        };

        CoverageAudit.findById = (async () => auditDoc) as unknown as typeof CoverageAudit.findById;
        Syllabus.findOne = (async () => ({
            _id: syllabusId,
            ownerId,
            workspaceId,
            units: [
                {
                    unitId: "u1",
                    title: "Search & Logic",
                    order: 0,
                    topics: [
                        {
                            topicId: "t-covered",
                            title: "A* Search",
                            order: 0,
                            keywords: ["heuristic"],
                            aiSuggestedKeywords: [],
                            subtopics: [],
                        },
                        {
                            topicId: "t-partial",
                            title: "Alpha-Beta Pruning",
                            order: 1,
                            keywords: ["minimax"],
                            aiSuggestedKeywords: [],
                            subtopics: [],
                        },
                        {
                            topicId: "t-missing",
                            title: "Markov Decision Processes",
                            order: 2,
                            keywords: ["bellman"],
                            aiSuggestedKeywords: [],
                            subtopics: [],
                        },
                        {
                            topicId: "t-error",
                            title: "Bayesian Networks",
                            order: 3,
                            keywords: ["dag"],
                            aiSuggestedKeywords: [],
                            subtopics: [],
                        },
                    ],
                },
            ],
        })) as unknown as typeof Syllabus.findOne;

        DocumentModel.find = (() => ({
            select: async () => [
                {
                    _id: docId1,
                    originalName: "ai-textbook.pdf",
                    status: "completed",
                },
            ],
        })) as unknown as typeof DocumentModel.find;
        CoverageResult.deleteMany = (async () => ({
            deletedCount: 0,
        })) as unknown as typeof CoverageResult.deleteMany;

        const savedResults: Array<Record<string, unknown>> = [];
        CoverageResult.create = (async (doc: Record<string, unknown>) => {
            savedResults.push(doc);
            return doc;
        }) as unknown as typeof CoverageResult.create;

        const fakeEmbeddingProvider: IEmbeddingProvider = {
            providerName: "mock",
            modelName: "gemini-embedding-001",
            dimensions: 4,
            embedText: async () => [0.1, 0.2, 0.3, 0.4],
            embedBatch: async (texts) => texts.map(() => [0.1, 0.2, 0.3, 0.4]),
        };
        const embedder = new EmbeddingService({
            provider: fakeEmbeddingProvider,
            maxRetries: 0,
        });

        let llmCallCount = 0;
        const fakeLlm: ILlmProvider = {
            providerName: "mock",
            modelName: "gemini-3.8-flash",
            generateAnswer: async () => {
                llmCallCount += 1;
                if (llmCallCount === 1) {
                    // Topic 1: covered + includes a fabricated chunkId that MUST be stripped
                    return {
                        model: "gemini-3.8-flash",
                        finishReason: "STOP",
                        text: JSON.stringify({
                            status: "covered",
                            confidence: 0.92,
                            explanation: "A* search and admissible heuristics are explained in detail.",
                            matchedTerms: ["heuristic"],
                            supportingChunkIds: [
                                verifiedChunkId1.toString(),
                                "fabricated-chunk-id-999",
                            ],
                        }),
                    };
                }
                // Topic 2: partial
                return {
                    model: "gemini-3.8-flash",
                    finishReason: "STOP",
                    text: JSON.stringify({
                        status: "partial",
                        confidence: 0.65,
                        explanation: "Minimax is covered, but alpha-beta pruning cutoffs are only briefly noted.",
                        uncertaintyNote: "Pruning pseudocode is absent.",
                        matchedTerms: ["minimax"],
                        supportingChunkIds: [verifiedChunkId2.toString()],
                    }),
                };
            },
        };

        const mockSearchFn = async ({ query }: { query: string }) => {
            if (query.includes("A* Search")) {
                return {
                    query,
                    topK: 5,
                    model: "gemini-embedding-001",
                    dimensions: 4,
                    total: 1,
                    results: [
                        {
                            chunkId: verifiedChunkId1.toString(),
                            documentId: docId1.toString(),
                            documentName: "ai-textbook.pdf",
                            workspaceId: workspaceId.toString(),
                            pageNumber: 14,
                            chunkIndex: 2,
                            text: "A* search combines g(n) + h(n) with an admissible heuristic.",
                            score: 0.89,
                        },
                    ],
                };
            }
            if (query.includes("Alpha-Beta")) {
                return {
                    query,
                    topK: 5,
                    model: "gemini-embedding-001",
                    dimensions: 4,
                    total: 1,
                    results: [
                        {
                            chunkId: verifiedChunkId2.toString(),
                            documentId: docId1.toString(),
                            documentName: "ai-textbook.pdf",
                            workspaceId: workspaceId.toString(),
                            pageNumber: 19,
                            chunkIndex: 4,
                            text: "Minimax evaluates game trees; alpha-beta pruning reduces branches.",
                            score: 0.72,
                        },
                    ],
                };
            }
            if (query.includes("Bayesian")) {
                throw new AppError("Atlas index temporarily unavailable", 503);
            }
            return {
                query,
                topK: 5,
                model: "gemini-embedding-001",
                dimensions: 4,
                total: 0,
                results: [],
            };
        };

        const finalAudit = await runCoverageAudit(
            auditId.toString(),
            ownerId.toString(),
            {
                embeddingService: embedder,
                llmProvider: fakeLlm,
                searchFn: mockSearchFn as unknown as typeof import("../src/services/semanticSearch.service.js").semanticSearch,
                keywordSearchFn: async () => [],
                topicDelayMs: 0,
            }
        );

        assert.equal(finalAudit.status, "completed");
        assert.equal(finalAudit.summary.coveredCount, 1);
        assert.equal(finalAudit.summary.partialCount, 1);
        assert.equal(finalAudit.summary.missingCount, 1);
        assert.equal(finalAudit.summary.notCheckedCount, 1);
        assert.equal(finalAudit.summary.coveragePercentage, 38); // (1 + 0.5)/4 = 37.5 -> 38

        // Verify evidence came strictly from verified DB chunk (no fabricated chunkId)
        const coveredEv = savedResults[0].evidence as Array<{
            chunkId: mongoose.Types.ObjectId;
            pageNumber: number;
            documentName: string;
        }>;
        assert.equal(coveredEv.length, 1);
        assert.equal(coveredEv[0].chunkId.toString(), verifiedChunkId1.toString());
        assert.equal(coveredEv[0].pageNumber, 14);
        assert.equal(coveredEv[0].documentName, "ai-textbook.pdf");

        // Retrieval failure (Bayesian) was marked not_checked, NEVER missing
        assert.equal(savedResults[3].effectiveStatus, "not_checked");
    });

    it("applies and clears user overrides while keeping original aiAssessment intact", async () => {
        const auditId = new mongoose.Types.ObjectId();
        const resultId = new mongoose.Types.ObjectId();

        CoverageAudit.findById = (async () => ({
            _id: auditId,
            ownerId,
            workspaceId,
            status: "completed",
        })) as unknown as typeof CoverageAudit.findById;

        const fakeResult = {
            _id: resultId,
            auditId,
            ownerId,
            workspaceId,
            syllabusId,
            unitId: "u1",
            unitTitle: "Unit 1",
            topicId: "t1",
            topicTitle: "Paging",
            subtopicTitles: [],
            order: 0,
            effectiveStatus: "partial" as "covered" | "partial" | "missing" | "not_checked",
            aiAssessment: {
                status: "partial" as const,
                confidence: 0.6,
                explanation: "Short overview found.",
                uncertaintyNote: null,
                topSimilarityScore: 0.64,
                matchedTerms: ["paging"],
                failureReason: null,
                evaluatedAt: new Date(),
            },
            userOverride: {
                isOverridden: false,
                status: null as "covered" | "partial" | "missing" | "not_checked" | null,
                reason: null as string | null,
                updatedAt: null as Date | null,
            },
            evidence: [],
            createdAt: new Date(),
            updatedAt: new Date(),
            save: async () => fakeResult,
        };

        CoverageResult.findOne = (async () => fakeResult) as unknown as typeof CoverageResult.findOne;
        CoverageResult.find = (() => ({
            select: async () => [fakeResult],
        })) as unknown as typeof CoverageResult.find;
        CoverageAudit.findOneAndUpdate = (async () => ({})) as unknown as typeof CoverageAudit.findOneAndUpdate;

        const overridden = await overrideCoverageResult(
            auditId.toString(),
            "t1",
            ownerId.toString(),
            { status: "covered", reason: "Covered thoroughly in class handouts" }
        );

        assert.equal(overridden.result.effectiveStatus, "covered");
        assert.equal(overridden.result.aiAssessment.status, "partial");
        assert.equal(overridden.result.userOverride.isOverridden, true);
        assert.equal(overridden.summary.overriddenCount, 1);
        assert.equal(overridden.summary.coveredCount, 1);

        // Clear override -> restores aiAssessment.status
        const cleared = await overrideCoverageResult(
            auditId.toString(),
            "t1",
            ownerId.toString(),
            { status: null }
        );
        assert.equal(cleared.result.effectiveStatus, "partial");
        assert.equal(cleared.result.userOverride.isOverridden, false);
        assert.equal(cleared.summary.overriddenCount, 0);
    });

    it("handles durable job deduplication, retries with backoff, lease recovery, and cancellation", async () => {
        const jobId = new mongoose.Types.ObjectId();
        const targetId = new mongoose.Types.ObjectId();

        // Duplicate job rejection (409)
        BackgroundJob.findOne = (async () => ({
            _id: jobId,
            status: "running",
        })) as unknown as typeof BackgroundJob.findOne;

        await assert.rejects(
            () =>
                enqueueJob({
                    ownerId: ownerId.toString(),
                    workspaceId: workspaceId.toString(),
                    jobType: "coverage_audit",
                    targetId: targetId.toString(),
                }),
            (err: unknown) => err instanceof AppError && err.statusCode === 409
        );

        // Transient 429 schedules retry with exponential backoff instead of failing immediately
        const claimedJob = {
            _id: jobId,
            ownerId,
            workspaceId,
            jobType: "syllabus_extraction",
            targetId,
            status: "running",
            attempts: 1,
            maxAttempts: 3,
            progress: { current: 0, total: 1, percent: 0, stage: "queued" },
            startedAt: null as Date | null,
            save: async () => claimedJob,
        };

        BackgroundJob.findOneAndUpdate = (async (
            _filter: Record<string, unknown>,
            update: { $set?: Record<string, unknown> }
        ) => {
            if (update.$set?.status === "queued") {
                Object.assign(claimedJob, update.$set);
            }
            return claimedJob;
        }) as unknown as typeof BackgroundJob.findOneAndUpdate;
        BackgroundJob.findByIdAndUpdate = (async () => claimedJob) as unknown as typeof BackgroundJob.findByIdAndUpdate;

        const ran = await processNextQueuedJob("test-worker", {
            backoffBaseMs: 1000,
            extractSyllabusFn: async () => {
                throw new AppError("AI rate limit exceeded", 429);
            },
        });
        assert.equal(ran, true);
        assert.equal(claimedJob.status, "queued");

        // Stale expired job recovery: 1 requeued (attempts < maxAttempts), 1 failed + target marked failed
        const expiredRecoverable = {
            _id: new mongoose.Types.ObjectId(),
            jobType: "syllabus_extraction",
            targetId,
            status: "running",
            attempts: 1,
            maxAttempts: 3,
            leaseExpiresAt: new Date(Date.now() - 60000),
            progress: { current: 0, total: 1, percent: 0, stage: "extracting" },
            save: async () => expiredRecoverable,
        };
        const expiredExhausted = {
            _id: new mongoose.Types.ObjectId(),
            jobType: "coverage_audit",
            targetId,
            status: "running",
            attempts: 3,
            maxAttempts: 3,
            leaseExpiresAt: new Date(Date.now() - 60000),
            progress: { current: 1, total: 4, percent: 25, stage: "evaluating" },
            save: async () => expiredExhausted,
        };

        BackgroundJob.find = (async () => [
            expiredRecoverable,
            expiredExhausted,
        ]) as unknown as typeof BackgroundJob.find;

        let auditFailedUpdate = false;
        CoverageAudit.findOneAndUpdate = (async () => {
            auditFailedUpdate = true;
            return {};
        }) as unknown as typeof CoverageAudit.findOneAndUpdate;

        const recovery = await reclaimExpiredJobs();
        assert.equal(recovery.requeued, 1);
        assert.equal(recovery.failed, 1);
        assert.equal(expiredRecoverable.status, "queued");
        assert.equal(expiredExhausted.status, "failed");
        assert.equal(auditFailedUpdate, true);

        // Cancellation updates job + running CoverageAudit cleanly
        const cancellableJob = {
            _id: jobId,
            ownerId,
            workspaceId,
            jobType: "coverage_audit",
            targetId,
            status: "queued",
            attempts: 0,
            maxAttempts: 3,
            progress: { current: 0, total: 5, percent: 0, stage: "queued" },
            nextRunAt: new Date(),
            cancelledAt: null as Date | null,
            createdAt: new Date(),
            updatedAt: new Date(),
            save: async () => cancellableJob,
        } as unknown as IBackgroundJob;

        BackgroundJob.findById = (async () => cancellableJob) as unknown as typeof BackgroundJob.findById;
        CoverageAudit.findOneAndUpdate = (async () => ({})) as unknown as typeof CoverageAudit.findOneAndUpdate;

        const cancelled = await cancelJob(jobId.toString(), ownerId.toString());
        assert.equal(cancelled.status, "cancelled");
    });

    it("cascades workspace deletion across syllabi/audits/jobs and marks audits stale on document deletion", async () => {
        const deletedCollections: string[] = [];
        const deletedFiles: string[] = [];

        Workspace.findById = (async () => ({
            _id: workspaceId,
            ownerId,
        })) as unknown as typeof Workspace.findById;
        Workspace.findOneAndDelete = (async () => ({
            _id: workspaceId,
        })) as unknown as typeof Workspace.findOneAndDelete;
        DocumentModel.find = (() => ({
            select: async () => [{ storageKey: "u/ws/notes.pdf" }],
        })) as unknown as typeof DocumentModel.find;
        Syllabus.find = (() => ({
            select: async () => [{ storageKey: "u/ws/syllabus.pdf" }],
        })) as unknown as typeof Syllabus.find;
        Conversation.find = (() => ({
            select: async () => [],
        })) as unknown as typeof Conversation.find;
        Conversation.deleteMany = (async () => {
            deletedCollections.push("Conversation");
            return { deletedCount: 0 };
        }) as unknown as typeof Conversation.deleteMany;
        DocumentChunk.deleteMany = (async () => {
            deletedCollections.push("DocumentChunk");
            return { deletedCount: 0 };
        }) as unknown as typeof DocumentChunk.deleteMany;
        DocumentModel.deleteMany = (async () => {
            deletedCollections.push("Document");
            return { deletedCount: 1 };
        }) as unknown as typeof DocumentModel.deleteMany;
        CoverageResult.deleteMany = (async () => {
            deletedCollections.push("CoverageResult");
            return { deletedCount: 4 };
        }) as unknown as typeof CoverageResult.deleteMany;
        CoverageAudit.deleteMany = (async () => {
            deletedCollections.push("CoverageAudit");
            return { deletedCount: 1 };
        }) as unknown as typeof CoverageAudit.deleteMany;
        BackgroundJob.deleteMany = (async () => {
            deletedCollections.push("BackgroundJob");
            return { deletedCount: 2 };
        }) as unknown as typeof BackgroundJob.deleteMany;
        Syllabus.deleteMany = (async () => {
            deletedCollections.push("Syllabus");
            return { deletedCount: 1 };
        }) as unknown as typeof Syllabus.deleteMany;
        storageService.deleteFile = async (key) => {
            deletedFiles.push(key);
        };

        await deleteWorkspace(workspaceId.toString(), ownerId.toString());

        assert.ok(deletedCollections.includes("CoverageResult"));
        assert.ok(deletedCollections.includes("CoverageAudit"));
        assert.ok(deletedCollections.includes("BackgroundJob"));
        assert.ok(deletedCollections.includes("Syllabus"));
        assert.deepEqual(deletedFiles.sort(), [
            "u/ws/notes.pdf",
            "u/ws/syllabus.pdf",
        ]);

        // Document deletion marks audits referencing docId1 as stale
        let staleUpdateCalled = false;
        DocumentModel.findById = (async () => ({
            _id: docId1,
            ownerId,
            workspaceId,
            storageKey: "u/ws/notes.pdf",
        })) as unknown as typeof DocumentModel.findById;
        DocumentModel.findOneAndDelete = (async () => ({
            _id: docId1,
        })) as unknown as typeof DocumentModel.findOneAndDelete;
        CoverageAudit.updateMany = (async () => {
            staleUpdateCalled = true;
            return { modifiedCount: 1 };
        }) as unknown as typeof CoverageAudit.updateMany;

        await deleteDocument(docId1.toString(), ownerId.toString(), {
            saveFile: async () => ({ storageKey: "" }),
            readFile: async () => Buffer.alloc(0),
            deleteFile: async () => {},
            exists: async () => false,
        });
        assert.equal(staleUpdateCalled, true);
    });

    it("enforces coverage-audit, job ownership, and serves OpenAPI + Scalar docs", async () => {
        User.findById = (() => ({
            select: async () => ({ _id: ownerId, tokenVersion: 0 }),
        })) as unknown as typeof User.findById;

        const foreignAuditId = new mongoose.Types.ObjectId();
        CoverageAudit.findById = (async () => ({
            _id: foreignAuditId,
            ownerId: otherUserId,
            workspaceId,
        })) as unknown as typeof CoverageAudit.findById;

        const forbiddenRes = await fetch(
            `${baseUrl}/api/coverage-audits/${foreignAuditId.toString()}/results`,
            { headers: { Authorization: `Bearer ${ownerToken}` } }
        );
        assert.equal(forbiddenRes.status, 403);

        const openApiRes = await fetch(`${baseUrl}/api/openapi.json`);
        assert.equal(openApiRes.status, 200);
        const spec = (await openApiRes.json()) as {
            paths: Record<string, unknown>;
        };
        assert.ok(spec.paths["/api/workspaces/{id}/syllabi"]);
        assert.ok(spec.paths["/api/workspaces/{id}/coverage-audits"]);
        assert.ok(
            spec.paths["/api/coverage-audits/{id}/results/{topicId}/override"]
        );

        const scalarRes = await fetch(`${baseUrl}/api/docs`);
        assert.equal(scalarRes.status, 200);
        const html = await scalarRes.text();
        assert.ok(html.includes("api/openapi.json") || html.includes("scalar"));
    });

    it("supports multi-document $in pre-filtering in semanticSearch", async () => {
        Workspace.findById = (async () => ({
            _id: workspaceId,
            ownerId,
        })) as unknown as typeof Workspace.findById;
        DocumentModel.findById = (async (id: string) => ({
            _id: new mongoose.Types.ObjectId(id),
            ownerId,
            workspaceId,
        })) as unknown as typeof DocumentModel.findById;

        let capturedFilter: Record<string, unknown> | undefined;
        DocumentChunk.aggregate = (async (pipeline: Array<{ $vectorSearch?: { filter?: Record<string, unknown> } }>) => {
            capturedFilter = pipeline[0].$vectorSearch?.filter;
            return [];
        }) as unknown as typeof DocumentChunk.aggregate;

        await semanticSearch({
            workspaceId: workspaceId.toString(),
            ownerId: ownerId.toString(),
            query: "virtual memory",
            documentIds: [docId1.toString(), docId2.toString()],
            queryVectorOverride: [0.1, 0.2, 0.3],
        });

        assert.ok(capturedFilter);
        const docFilter = capturedFilter.documentId as { $in?: mongoose.Types.ObjectId[] };
        assert.equal(docFilter.$in?.length, 2);
    });
});
