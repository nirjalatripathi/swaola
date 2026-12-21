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
import Workspace from "../src/models/Workspace.js";
import DocumentModel from "../src/models/Document.js";
import DocumentChunk from "../src/models/DocumentChunk.js";
import {
    LocalStorageService,
    storageService,
} from "../src/services/storage.service.js";
import { uploadDocumentToWorkspace } from "../src/services/document.service.js";
import {
    sanitizeOriginalFilename,
    validateUploadedPdf,
    MAX_PDF_SIZE_BYTES,
} from "../src/utils/pdfValidation.js";

describe("Phase C: Document Management & PDF Upload", () => {
    let server: http.Server;
    let baseUrl: string;
    let tempUploadDir: string;
    const originalJwtSecret = process.env.JWT_SECRET;
    const originalUserFindById = User.findById;
    const originalWorkspaceFindById = Workspace.findById;
    const originalDocCreate = DocumentModel.create;
    const originalDocFind = DocumentModel.find;
    const originalDocCount = DocumentModel.countDocuments;
    const originalDocFindById = DocumentModel.findById;
    const originalDocFindOneAndDelete = DocumentModel.findOneAndDelete;
    const originalChunkDeleteMany = DocumentChunk.deleteMany;
    const originalSaveFile = storageService.saveFile;
    const originalDeleteFile = storageService.deleteFile;

    const ownerId = new mongoose.Types.ObjectId();
    const otherUserId = new mongoose.Types.ObjectId();
    const workspaceId = new mongoose.Types.ObjectId();
    let ownerToken = "";

    before(async () => {
        process.env.JWT_SECRET = "test-secret-key-for-document-tests";
        ownerToken = jwt.sign(
            { userId: ownerId.toString(), tokenVersion: 0 },
            process.env.JWT_SECRET
        );
        tempUploadDir = await fs.mkdtemp(
            path.join(os.tmpdir(), "swaola-upload-test-")
        );

        server = app.listen(0);
        await new Promise<void>((resolve) => {
            server.once("listening", () => resolve());
        });
        const address = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${address.port}`;
    });

    afterEach(() => {
        User.findById = originalUserFindById;
        Workspace.findById = originalWorkspaceFindById;
        DocumentModel.create = originalDocCreate;
        DocumentModel.find = originalDocFind;
        DocumentModel.countDocuments = originalDocCount;
        DocumentModel.findById = originalDocFindById;
        DocumentModel.findOneAndDelete = originalDocFindOneAndDelete;
        DocumentChunk.deleteMany = originalChunkDeleteMany;
        storageService.saveFile = originalSaveFile;
        storageService.deleteFile = originalDeleteFile;
    });

    after(async () => {
        process.env.JWT_SECRET = originalJwtSecret;
        await fs.rm(tempUploadDir, { recursive: true, force: true });
        await new Promise<void>((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
        });
    });

    const mockAuthAndOwnedWorkspace = () => {
        User.findById = (() => ({
            select: async () => ({ _id: ownerId, tokenVersion: 0 }),
        })) as unknown as typeof User.findById;

        Workspace.findById = (async (id: string) =>
            id === workspaceId.toString()
                ? { _id: workspaceId, ownerId, name: "Physics" }
                : null) as unknown as typeof Workspace.findById;
    };

    it("LocalStorageService saves under UUID, prevents path traversal, reads, and deletes", async () => {
        const localStore = new LocalStorageService(tempUploadDir);
        const sampleBytes = Buffer.from("%PDF-1.4\nsample content", "ascii");

        const { storageKey } = await localStore.saveFile({
            buffer: sampleBytes,
            ownerId: ownerId.toString(),
            workspaceId: workspaceId.toString(),
        });

        assert.equal(storageKey.endsWith(".pdf"), true);
        assert.equal(storageKey.includes(".."), false);
        assert.equal(await localStore.exists(storageKey), true);

        const readBack = await localStore.readFile(storageKey);
        assert.deepEqual(readBack, sampleBytes);

        await assert.rejects(
            () => localStore.readFile("../../etc/passwd"),
            /Invalid storage path/
        );

        await localStore.deleteFile(storageKey);
        assert.equal(await localStore.exists(storageKey), false);
        // Deleting twice should remain safe
        await localStore.deleteFile(storageKey);
    });

    it("validates PDF extension, MIME type, size, magic signature, and sanitizes filenames", () => {
        assert.equal(
            sanitizeOriginalFilename("../../secret/notes\x00.pdf"),
            "notes.pdf"
        );

        const makeFile = (
            overrides: Partial<Express.Multer.File>
        ): Express.Multer.File => ({
            fieldname: "file",
            originalname: "lecture.pdf",
            encoding: "7bit",
            mimetype: "application/pdf",
            size: 100,
            buffer: Buffer.from("%PDF-1.4\nhello"),
            stream: undefined as never,
            destination: "",
            filename: "",
            path: "",
            ...overrides,
        });

        assert.doesNotThrow(() => validateUploadedPdf(makeFile({})));
        assert.throws(() => validateUploadedPdf(undefined), /PDF file is required/);
        assert.throws(
            () => validateUploadedPdf(makeFile({ size: 0, buffer: Buffer.alloc(0) })),
            /empty/
        );
        assert.throws(
            () => validateUploadedPdf(makeFile({ size: MAX_PDF_SIZE_BYTES + 1 })),
            /10MB/
        );
        assert.throws(
            () => validateUploadedPdf(makeFile({ originalname: "notes.txt" })),
            /\.pdf/
        );
        assert.throws(
            () => validateUploadedPdf(makeFile({ mimetype: "image/png" })),
            /MIME type/
        );
        assert.throws(
            () =>
                validateUploadedPdf(
                    makeFile({ buffer: Buffer.from("NOT_A_PDF_HEADER") })
                ),
            /signature/
        );
    });

    it("uploads valid PDF, rejects fake PDF, and cleans up stored file if DB creation fails", async () => {
        mockAuthAndOwnedWorkspace();
        const localStore = new LocalStorageService(tempUploadDir);
        storageService.saveFile = localStore.saveFile.bind(localStore);
        storageService.deleteFile = localStore.deleteFile.bind(localStore);

        let savedStorageKey = "";
        DocumentModel.create = (async (payload: Record<string, unknown>) => {
            savedStorageKey = payload.storageKey as string;
            return {
                _id: new mongoose.Types.ObjectId(),
                ...payload,
                createdAt: new Date(),
                updatedAt: new Date(),
            };
        }) as unknown as typeof DocumentModel.create;

        // Valid multipart upload
        const form = new FormData();
        form.append(
            "file",
            new Blob([Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj")], {
                type: "application/pdf",
            }),
            "chapter1.pdf"
        );

        const uploadRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/documents`,
            {
                method: "POST",
                headers: { Authorization: `Bearer ${ownerToken}` },
                body: form,
            }
        );
        assert.equal(uploadRes.status, 201);
        const uploadBody = (await uploadRes.json()) as {
            success: boolean;
            document: Record<string, unknown>;
        };
        assert.equal(uploadBody.document.originalName, "chapter1.pdf");
        assert.equal(uploadBody.document.status, "uploaded");
        assert.equal("storageKey" in uploadBody.document, false);
        assert.equal(await localStore.exists(savedStorageKey), true);

        // Fake PDF (wrong magic bytes) rejected
        const fakeForm = new FormData();
        fakeForm.append(
            "file",
            new Blob([Buffer.from("plain text pretending to be pdf")], {
                type: "application/pdf",
            }),
            "fake.pdf"
        );
        const fakeRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/documents`,
            {
                method: "POST",
                headers: { Authorization: `Bearer ${ownerToken}` },
                body: fakeForm,
            }
        );
        assert.equal(fakeRes.status, 400);

        // DB failure triggers storage cleanup
        let cleanupDeletedKey = "";
        const spyStorage = {
            saveFile: async () => ({ storageKey: "user/ws/orphan.pdf" }),
            readFile: localStore.readFile.bind(localStore),
            deleteFile: async (key: string) => {
                cleanupDeletedKey = key;
            },
            exists: localStore.exists.bind(localStore),
        };
        DocumentModel.create = (async () => {
            throw new Error("Simulated DB failure");
        }) as unknown as typeof DocumentModel.create;

        await assert.rejects(
            () =>
                uploadDocumentToWorkspace(
                    workspaceId.toString(),
                    ownerId.toString(),
                    {
                        fieldname: "file",
                        originalname: "notes.pdf",
                        encoding: "7bit",
                        mimetype: "application/pdf",
                        size: 20,
                        buffer: Buffer.from("%PDF-1.4\nvalid header"),
                    } as Express.Multer.File,
                    spyStorage
                ),
            /Simulated DB failure/
        );
        assert.equal(cleanupDeletedKey, "user/ws/orphan.pdf");
    });

    it("enforces document ownership on list, get, and delete", async () => {
        mockAuthAndOwnedWorkspace();
        const docId = new mongoose.Types.ObjectId();

        DocumentModel.find = (() => ({
            sort: () => ({
                skip: () => ({
                    limit: async () => [
                        {
                            _id: docId,
                            workspaceId,
                            ownerId,
                            originalName: "syllabus.pdf",
                            mimeType: "application/pdf",
                            fileSize: 512,
                            status: "uploaded",
                            pageCount: 0,
                            errorMessage: null,
                            createdAt: new Date(),
                            updatedAt: new Date(),
                        },
                    ],
                }),
            }),
        })) as unknown as typeof DocumentModel.find;
        DocumentModel.countDocuments = (async () => 1) as unknown as typeof DocumentModel.countDocuments;

        const listRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/documents?page=1&limit=5`,
            { headers: { Authorization: `Bearer ${ownerToken}` } }
        );
        assert.equal(listRes.status, 200);
        const listBody = (await listRes.json()) as {
            documents: Array<{ originalName: string }>;
            pagination: { total: number };
        };
        assert.equal(listBody.documents.length, 1);
        assert.equal(listBody.pagination.total, 1);

        // Foreign document returns 403
        DocumentModel.findById = (async () => ({
            _id: docId,
            workspaceId,
            ownerId: otherUserId,
            storageKey: "other/ws/file.pdf",
        })) as unknown as typeof DocumentModel.findById;

        const forbiddenGet = await fetch(
            `${baseUrl}/api/documents/${docId.toString()}`,
            { headers: { Authorization: `Bearer ${ownerToken}` } }
        );
        assert.equal(forbiddenGet.status, 403);

        // Owned document delete removes DB record and file
        let deletedStorageKey = "";
        storageService.deleteFile = async (key: string) => {
            deletedStorageKey = key;
        };
        DocumentModel.findById = (async () => ({
            _id: docId,
            workspaceId,
            ownerId,
            storageKey: "owner/ws/file.pdf",
        })) as unknown as typeof DocumentModel.findById;
        DocumentModel.findOneAndDelete = (async () => ({
            _id: docId,
        })) as unknown as typeof DocumentModel.findOneAndDelete;
        DocumentChunk.deleteMany = (async () => ({
            deletedCount: 0,
        })) as unknown as typeof DocumentChunk.deleteMany;

        const delRes = await fetch(
            `${baseUrl}/api/documents/${docId.toString()}`,
            {
                method: "DELETE",
                headers: { Authorization: `Bearer ${ownerToken}` },
            }
        );
        assert.equal(delRes.status, 200);
        assert.equal(deletedStorageKey, "owner/ws/file.pdf");
    });
});
