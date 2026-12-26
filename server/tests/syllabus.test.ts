import { after, afterEach, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import app from "../src/app.js";
import BackgroundJob from "../src/models/BackgroundJob.js";
import CoverageAudit from "../src/models/CoverageAudit.js";
import CoverageResult from "../src/models/CoverageResult.js";
import Syllabus, { ISyllabus } from "../src/models/Syllabus.js";
import User from "../src/models/User.js";
import Workspace from "../src/models/Workspace.js";
import { ILlmProvider } from "../src/services/llm/llmProvider.interface.js";
import { IStorageService, storageService } from "../src/services/storage.service.js";
import {
    confirmSyllabus,
    createSyllabusInWorkspace,
    deleteSyllabus,
    extractSyllabusStructure,
    updateSyllabusStructure,
} from "../src/services/syllabus.service.js";

const buildMinimalSyllabusPdf = (pageTexts: string[]): Buffer => {
    const objects: string[] = [
        "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        "",
        "3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    ];
    const pageObjNums: number[] = [];

    for (let i = 0; i < pageTexts.length; i++) {
        const pageObjNum = 4 + i * 2;
        const contentObjNum = 5 + i * 2;
        pageObjNums.push(pageObjNum);

        const escaped = pageTexts[i]
            .replace(/\\/g, "\\\\")
            .replace(/\(/g, "\\(")
            .replace(/\)/g, "\\)");
        const streamBody = escaped ? `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET\n` : "";

        objects.push(
            `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`
        );
        objects.push(
            `${contentObjNum} 0 obj\n<< /Length ${Buffer.byteLength(streamBody, "utf8")} >>\nstream\n${streamBody}endstream\nendobj\n`
        );
    }

    objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageObjNums.length} >>\nendobj\n`;

    let pdf = "%PDF-1.4\n";
    const offsets = [0];
    for (const obj of objects) {
        offsets.push(Buffer.byteLength(pdf, "utf8"));
        pdf += obj;
    }
    const xrefOffset = Buffer.byteLength(pdf, "utf8");
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i++) {
        pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    return Buffer.from(pdf, "utf8");
};

describe("Syllabus Map Extraction, Editing & Protected APIs", () => {
    let server: http.Server;
    let baseUrl: string;
    const originalJwtSecret = process.env.JWT_SECRET;
    const originalRateMax = process.env.AI_RATE_LIMIT_MAX_REQUESTS;

    const originalUserFindById = User.findById;
    const originalWsFindById = Workspace.findById;
    const originalSyllabusFindOne = Syllabus.findOne;
    const originalSyllabusCreate = Syllabus.create;
    const originalSyllabusFindById = Syllabus.findById;
    const originalSyllabusFind = Syllabus.find;
    const originalSyllabusCount = Syllabus.countDocuments;
    const originalSyllabusUpdate = Syllabus.findByIdAndUpdate;
    const originalSyllabusDelete = Syllabus.findOneAndDelete;
    const originalAuditUpdateMany = CoverageAudit.updateMany;
    const originalAuditDeleteMany = CoverageAudit.deleteMany;
    const originalResultDeleteMany = CoverageResult.deleteMany;
    const originalJobFindOne = BackgroundJob.findOne;
    const originalJobCreate = BackgroundJob.create;
    const originalJobDeleteMany = BackgroundJob.deleteMany;
    const originalDeleteFile = storageService.deleteFile;

    const ownerId = new mongoose.Types.ObjectId();
    const otherUserId = new mongoose.Types.ObjectId();
    const workspaceId = new mongoose.Types.ObjectId();
    let ownerToken = "";

    const mockAuthAndWorkspace = (wsOwner = ownerId) => {
        User.findById = (() => ({
            select: async () => ({ _id: ownerId, tokenVersion: 0 }),
        })) as unknown as typeof User.findById;
        Workspace.findById = (async () => ({
            _id: workspaceId,
            ownerId: wsOwner,
            name: "DBMS",
        })) as unknown as typeof Workspace.findById;
    };

    before(async () => {
        process.env.JWT_SECRET = "syllabus-test-secret";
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
        process.env.AI_RATE_LIMIT_MAX_REQUESTS = originalRateMax;
        await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    afterEach(() => {
        process.env.AI_RATE_LIMIT_MAX_REQUESTS = originalRateMax;
        User.findById = originalUserFindById;
        Workspace.findById = originalWsFindById;
        Syllabus.findOne = originalSyllabusFindOne;
        Syllabus.create = originalSyllabusCreate;
        Syllabus.findById = originalSyllabusFindById;
        Syllabus.find = originalSyllabusFind;
        Syllabus.countDocuments = originalSyllabusCount;
        Syllabus.findByIdAndUpdate = originalSyllabusUpdate;
        Syllabus.findOneAndDelete = originalSyllabusDelete;
        CoverageAudit.updateMany = originalAuditUpdateMany;
        CoverageAudit.deleteMany = originalAuditDeleteMany;
        CoverageResult.deleteMany = originalResultDeleteMany;
        BackgroundJob.findOne = originalJobFindOne;
        BackgroundJob.create = originalJobCreate;
        BackgroundJob.deleteMany = originalJobDeleteMany;
        storageService.deleteFile = originalDeleteFile;
    });

    it("validates Syllabus Mongoose schema fields and indexes", () => {
        const badSyllabus = new Syllabus({ title: "No owner" });
        assert.ok(badSyllabus.validateSync());

        const valid = new Syllabus({
            ownerId,
            workspaceId,
            title: "CS-301 Operating Systems",
            sourceType: "text",
            inputHash: "abc123",
            status: "draft",
        });
        assert.equal(valid.validateSync(), undefined);

        const indexes = Syllabus.schema.indexes();
        assert.equal(
            indexes.some(
                ([fields]) => fields.ownerId === 1 && fields.workspaceId === 1
            ),
            true
        );
    });

    it("detects duplicate syllabi in the same workspace and rolls back storage on DB failure", async () => {
        mockAuthAndWorkspace();

        Syllabus.findOne = (() => ({
            select: async () => ({
                _id: new mongoose.Types.ObjectId(),
                title: "Existing OS Syllabus",
                status: "confirmed",
            }),
        })) as unknown as typeof Syllabus.findOne;

        await assert.rejects(
            () =>
                createSyllabusInWorkspace({
                    workspaceId: workspaceId.toString(),
                    ownerId: ownerId.toString(),
                    title: "Duplicate OS Syllabus",
                    rawText: "Unit 1: Process Management, Threads, CPU Scheduling.",
                }),
            (err: unknown) =>
                err instanceof Error &&
                err.message.includes("already exists in this workspace")
        );

        // Verify storage rollback if DB save fails for PDF syllabus
        Syllabus.findOne = (() => ({
            select: async () => null,
        })) as unknown as typeof Syllabus.findOne;
        Syllabus.create = (async () => {
            throw new Error("Simulated syllabus insert error");
        }) as unknown as typeof Syllabus.create;

        let rolledBackKey = "";
        const mockStorage: IStorageService = {
            saveFile: async () => ({ storageKey: "user/ws/orphan-syl.pdf" }),
            readFile: async () => Buffer.alloc(0),
            deleteFile: async (key) => {
                rolledBackKey = key;
            },
            exists: async () => false,
        };

        await assert.rejects(
            () =>
                createSyllabusInWorkspace(
                    {
                        workspaceId: workspaceId.toString(),
                        ownerId: ownerId.toString(),
                        file: {
                            originalname: "syllabus.pdf",
                            mimetype: "application/pdf",
                            size: 32,
                            buffer: Buffer.from("%PDF-1.4\nsyllabus body"),
                        } as Express.Multer.File,
                    },
                    { storage: mockStorage }
                ),
            /Simulated syllabus insert error/
        );
        assert.equal(rolledBackKey, "user/ws/orphan-syl.pdf");
    });

    it("extracts page-preserving syllabus structure, deduplicates topics, bounds pages, and handles invalid JSON safely", async () => {
        const syllabusId = new mongoose.Types.ObjectId();
        const pdfBuffer = buildMinimalSyllabusPdf([
            "Unit 1: Database Design - ER Model and Normalization",
            "Unit 2: Transactions and Concurrency Control",
        ]);

        const fakeDoc = {
            _id: syllabusId,
            ownerId,
            workspaceId,
            title: "DBMS Syllabus",
            sourceType: "pdf",
            originalName: "dbms-syllabus.pdf",
            storageKey: "owner/ws/dbms-syllabus.pdf",
            fileSize: pdfBuffer.length,
            pageCount: 0,
            sourceText: "",
            inputHash: "hash1",
            status: "processing",
            errorMessage: null as string | null,
            revision: 1,
            confirmedAt: null as Date | null,
            extractionMetadata: {
                model: null as string | null,
                promptVersion: null as string | null,
                extractedAt: null as Date | null,
                warnings: [] as string[],
            },
            units: [] as ISyllabus["units"],
            createdAt: new Date(),
            updatedAt: new Date(),
            save: async () => fakeDoc,
        };

        Syllabus.findById = (async () => fakeDoc) as unknown as typeof Syllabus.findById;

        const mockStorage: IStorageService = {
            saveFile: async () => ({ storageKey: "k" }),
            readFile: async () => pdfBuffer,
            deleteFile: async () => {},
            exists: async () => true,
        };

        const mockLlm: ILlmProvider = {
            providerName: "mock",
            modelName: "gemini-3.8-flash",
            generateAnswer: async () => ({
                model: "gemini-3.8-flash",
                finishReason: "STOP",
                text: JSON.stringify({
                    suggestedTitle: "DBMS Course",
                    warnings: [],
                    units: [
                        {
                            unitNumber: "Unit 1",
                            title: "Database Design",
                            sourcePageStart: 1,
                            sourcePageEnd: 99, // out of bounds -> should clamp to null
                            topics: [
                                {
                                    title: "Normalization",
                                    description: "1NF, 2NF, 3NF, BCNF",
                                    keywords: ["BCNF", "3NF"],
                                    aiSuggestedKeywords: ["functional dependency"],
                                    learningOutcomes: ["Design normalized schemas"],
                                    sourcePageNumber: 1,
                                    subtopics: [
                                        {
                                            title: "BCNF",
                                            sourcePageNumber: 1,
                                        },
                                    ],
                                },
                                {
                                    title: "Normalization", // duplicate topic inside same unit
                                    keywords: ["BCNF"],
                                    sourcePageNumber: 1,
                                },
                            ],
                        },
                    ],
                }),
            }),
        };

        const extracted = await extractSyllabusStructure(
            syllabusId.toString(),
            ownerId.toString(),
            { storage: mockStorage, llmProvider: mockLlm }
        );

        assert.equal(extracted.status, "draft");
        assert.equal(extracted.pageCount, 2);
        assert.equal(extracted.units.length, 1);
        assert.equal(extracted.units[0].topics.length, 1);
        assert.equal(extracted.units[0].sourcePageEnd, null);
        assert.deepEqual(extracted.units[0].topics[0].keywords, ["BCNF", "3NF"]);
        assert.deepEqual(extracted.units[0].topics[0].aiSuggestedKeywords, [
            "functional dependency",
        ]);
        assert.ok(
            extracted.extractionMetadata.warnings.some((w) =>
                w.includes("Skipped duplicate topic")
            )
        );

        // Invalid Gemini JSON fails cleanly without leaving stuck 'processing'
        fakeDoc.status = "processing";
        const brokenLlm: ILlmProvider = {
            providerName: "mock",
            modelName: "gemini-3.8-flash",
            generateAnswer: async () => ({
                model: "gemini-3.8-flash",
                text: "NOT_VALID_JSON{{{",
            }),
        };

        await assert.rejects(
            () =>
                extractSyllabusStructure(
                    syllabusId.toString(),
                    ownerId.toString(),
                    { storage: mockStorage, llmProvider: brokenLlm }
                ),
            /invalid JSON format/i
        );
        assert.equal(fakeDoc.status, "failed");
        assert.ok(fakeDoc.errorMessage);
    });

    it("edits syllabus units/topics, marks dependent audits stale, confirms, and deletes cleanly", async () => {
        const syllabusId = new mongoose.Types.ObjectId();
        let staleMarked = false;
        let deletedPdfKey = "";

        const fakeDoc = {
            _id: syllabusId,
            ownerId,
            workspaceId,
            title: "Original Syllabus",
            sourceType: "pdf" as const,
            storageKey: "owner/ws/syl.pdf",
            status: "confirmed" as "draft" | "processing" | "confirmed" | "failed",
            revision: 1,
            confirmedAt: new Date() as Date | null,
            units: [] as ISyllabus["units"],
            createdAt: new Date(),
            updatedAt: new Date(),
            save: async () => fakeDoc,
        };

        Syllabus.findById = (async () => fakeDoc) as unknown as typeof Syllabus.findById;
        CoverageAudit.updateMany = (async () => {
            staleMarked = true;
            return { modifiedCount: 1 };
        }) as unknown as typeof CoverageAudit.updateMany;

        const updated = await updateSyllabusStructure(
            syllabusId.toString(),
            ownerId.toString(),
            {
                title: "Updated Syllabus",
                units: [
                    {
                        unitNumber: "Unit 1",
                        title: "Foundations",
                        topics: [
                            {
                                title: "Relational Algebra",
                                keywords: ["selection", "projection"],
                                aiSuggestedKeywords: [],
                                learningOutcomes: [],
                                subtopics: [],
                            },
                        ],
                    },
                ],
            }
        );

        assert.equal(updated.title, "Updated Syllabus");
        assert.equal(updated.revision, 2);
        assert.equal(updated.status, "draft");
        assert.equal(updated.confirmedAt, null);
        assert.equal(staleMarked, true);

        const confirmed = await confirmSyllabus(
            syllabusId.toString(),
            ownerId.toString()
        );
        assert.equal(confirmed.status, "confirmed");
        assert.ok(confirmed.confirmedAt);

        CoverageResult.deleteMany = (async () => ({ deletedCount: 2 })) as unknown as typeof CoverageResult.deleteMany;
        CoverageAudit.deleteMany = (async () => ({ deletedCount: 1 })) as unknown as typeof CoverageAudit.deleteMany;
        BackgroundJob.deleteMany = (async () => ({ deletedCount: 1 })) as unknown as typeof BackgroundJob.deleteMany;
        Syllabus.findOneAndDelete = (async () => fakeDoc) as unknown as typeof Syllabus.findOneAndDelete;

        await deleteSyllabus(syllabusId.toString(), ownerId.toString(), {
            saveFile: async () => ({ storageKey: "" }),
            readFile: async () => Buffer.alloc(0),
            deleteFile: async (key) => {
                deletedPdfKey = key;
            },
            exists: async () => false,
        });
        assert.equal(deletedPdfKey, "owner/ws/syl.pdf");
    });

    it("enforces auth, workspace ownership, validation, and AI rate limiting on syllabus HTTP routes", async () => {
        // Missing auth -> 401
        const unauth = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/syllabi`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    rawText: "Unit 1: Introduction to Algorithms",
                }),
            }
        );
        assert.equal(unauth.status, 401);

        // Foreign workspace -> 403
        mockAuthAndWorkspace(otherUserId);
        const forbidden = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/syllabi`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({
                    rawText: "Unit 1: Introduction to Algorithms and Graphs",
                }),
            }
        );
        assert.equal(forbidden.status, 403);

        // Owned workspace text syllabus upload -> 201 + queued job
        mockAuthAndWorkspace(ownerId);
        const createdSyllabusId = new mongoose.Types.ObjectId();
        const createdJobId = new mongoose.Types.ObjectId();
        Syllabus.findOne = (() => ({
            select: async () => null,
        })) as unknown as typeof Syllabus.findOne;
        Syllabus.create = (async (doc: Record<string, unknown>) => ({
            _id: createdSyllabusId,
            ...doc,
            createdAt: new Date(),
            updatedAt: new Date(),
        })) as unknown as typeof Syllabus.create;
        BackgroundJob.findOne = (async () => null) as unknown as typeof BackgroundJob.findOne;
        BackgroundJob.create = (async (doc: Record<string, unknown>) => ({
            _id: createdJobId,
            ...doc,
            createdAt: new Date(),
            updatedAt: new Date(),
        })) as unknown as typeof BackgroundJob.create;

        // Hit 1 was the 403 check above for this userId, so limit=2 allows okRes (hit 2) and blocks hit 3 with 429
        process.env.AI_RATE_LIMIT_MAX_REQUESTS = "2";
        const okRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/syllabi`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({
                    title: "Algorithms",
                    rawText: "Unit 1: Asymptotic notation, Recurrences, Divide and Conquer.",
                }),
            }
        );
        assert.equal(okRes.status, 201);
        const okBody = (await okRes.json()) as {
            syllabus: { id: string; status: string };
            job: { id: string; jobType: string };
        };
        assert.equal(okBody.syllabus.id, createdSyllabusId.toString());
        assert.equal(okBody.syllabus.status, "processing");
        assert.equal(okBody.job.jobType, "syllabus_extraction");

        // Second immediate call with AI_RATE_LIMIT_MAX_REQUESTS=1 -> 429
        const rateLimitedRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/syllabi`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({
                    title: "Algorithms 2",
                    rawText: "Unit 2: Greedy Algorithms and Dynamic Programming.",
                }),
            }
        );
        assert.equal(rateLimitedRes.status, 429);
    });
});
