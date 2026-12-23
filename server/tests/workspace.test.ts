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
import Conversation from "../src/models/Conversation.js";
import {
    createWorkspaceSchema,
    updateWorkspaceSchema,
    workspacePaginationSchema,
} from "../src/validators/workspace.validation.js";

describe("Phase B: Workspace Management", () => {
    let server: http.Server;
    let baseUrl: string;
    const originalJwtSecret = process.env.JWT_SECRET;
    const originalUserFindById = User.findById;
    const originalWorkspaceCreate = Workspace.create;
    const originalWorkspaceFind = Workspace.find;
    const originalWorkspaceCount = Workspace.countDocuments;
    const originalWorkspaceFindById = Workspace.findById;
    const originalWorkspaceFindOneAndDelete = Workspace.findOneAndDelete;
    const originalDocumentFind = DocumentModel.find;
    const originalDocumentDeleteMany = DocumentModel.deleteMany;
    const originalChunkDeleteMany = DocumentChunk.deleteMany;
    const originalConversationFind = Conversation.find;
    const originalConversationDeleteMany = Conversation.deleteMany;

    const ownerId = new mongoose.Types.ObjectId();
    const otherUserId = new mongoose.Types.ObjectId();
    let ownerToken = "";

    before(async () => {
        process.env.JWT_SECRET = "test-secret-key-for-workspace-tests";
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
        User.findById = originalUserFindById;
        Workspace.create = originalWorkspaceCreate;
        Workspace.find = originalWorkspaceFind;
        Workspace.countDocuments = originalWorkspaceCount;
        Workspace.findById = originalWorkspaceFindById;
        Workspace.findOneAndDelete = originalWorkspaceFindOneAndDelete;
        DocumentModel.find = originalDocumentFind;
        DocumentModel.deleteMany = originalDocumentDeleteMany;
        DocumentChunk.deleteMany = originalChunkDeleteMany;
        Conversation.find = originalConversationFind;
        Conversation.deleteMany = originalConversationDeleteMany;
    });

    after(async () => {
        process.env.JWT_SECRET = originalJwtSecret;
        await new Promise<void>((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
        });
    });

    const mockAuthUser = (uid: mongoose.Types.ObjectId) => {
        User.findById = (() => ({
            select: async () => ({
                _id: uid,
                tokenVersion: 0,
            }),
        })) as unknown as typeof User.findById;
    };

    it("validates workspace Zod schemas", () => {
        assert.equal(createWorkspaceSchema.safeParse({ name: "A" }).success, false);
        assert.equal(
            createWorkspaceSchema.safeParse({
                name: "  DBMS Notes  ",
                description: "  Unit 1 to 5  ",
            }).success,
            true
        );
        assert.equal(updateWorkspaceSchema.safeParse({}).success, false);
        assert.equal(
            workspacePaginationSchema.safeParse({ page: "0" }).success,
            false
        );
        assert.equal(
            workspacePaginationSchema.safeParse({ limit: "100" }).success,
            false
        );
    });

    it("requires authentication for workspace endpoints", async () => {
        const res = await fetch(`${baseUrl}/api/workspaces`);
        assert.equal(res.status, 401);
    });

    it("creates a workspace using authenticated ownerId (ignoring body ownerId)", async () => {
        mockAuthUser(ownerId);
        let capturedCreatePayload: Record<string, unknown> | undefined;

        Workspace.create = (async (payload: Record<string, unknown>) => {
            capturedCreatePayload = payload;
            return {
                _id: new mongoose.Types.ObjectId(),
                ownerId: new mongoose.Types.ObjectId(payload.ownerId as string),
                name: payload.name,
                description: payload.description,
                createdAt: new Date(),
                updatedAt: new Date(),
            };
        }) as unknown as typeof Workspace.create;

        const res = await fetch(`${baseUrl}/api/workspaces`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${ownerToken}`,
            },
            body: JSON.stringify({
                name: "Operating Systems",
                description: "Lecture slides",
                ownerId: otherUserId.toString(),
            }),
        });

        assert.equal(res.status, 201);
        assert.equal(capturedCreatePayload?.ownerId, ownerId.toString());
        const body = (await res.json()) as {
            success: boolean;
            workspace: { name: string; ownerId: string };
        };
        assert.equal(body.success, true);
        assert.equal(body.workspace.name, "Operating Systems");
        assert.equal(body.workspace.ownerId, ownerId.toString());
    });

    it("lists workspaces with pagination and rejects invalid pagination", async () => {
        mockAuthUser(ownerId);

        const badRes = await fetch(`${baseUrl}/api/workspaces?page=-1`, {
            headers: { Authorization: `Bearer ${ownerToken}` },
        });
        assert.equal(badRes.status, 400);

        const sampleWorkspace = {
            _id: new mongoose.Types.ObjectId(),
            ownerId,
            name: "Algorithms",
            description: "Graphs",
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        Workspace.find = (() => ({
            sort: () => ({
                skip: () => ({
                    limit: async () => [sampleWorkspace],
                }),
            }),
        })) as unknown as typeof Workspace.find;
        Workspace.countDocuments = (async () => 3) as unknown as typeof Workspace.countDocuments;

        const res = await fetch(`${baseUrl}/api/workspaces?page=2&limit=1`, {
            headers: { Authorization: `Bearer ${ownerToken}` },
        });
        assert.equal(res.status, 200);
        const body = (await res.json()) as {
            success: boolean;
            workspaces: Array<{ name: string }>;
            pagination: {
                page: number;
                limit: number;
                total: number;
                totalPages: number;
            };
        };
        assert.equal(body.workspaces.length, 1);
        assert.deepEqual(body.pagination, {
            page: 2,
            limit: 1,
            total: 3,
            totalPages: 3,
        });
    });

    it("blocks access to another user's workspace (403) and handles missing/invalid IDs (404/400)", async () => {
        mockAuthUser(ownerId);

        const invalidIdRes = await fetch(`${baseUrl}/api/workspaces/not-an-id`, {
            headers: { Authorization: `Bearer ${ownerToken}` },
        });
        assert.equal(invalidIdRes.status, 400);

        Workspace.findById = (async () => null) as unknown as typeof Workspace.findById;
        const missingRes = await fetch(
            `${baseUrl}/api/workspaces/${new mongoose.Types.ObjectId().toString()}`,
            { headers: { Authorization: `Bearer ${ownerToken}` } }
        );
        assert.equal(missingRes.status, 404);

        const foreignWsId = new mongoose.Types.ObjectId();
        Workspace.findById = (async () => ({
            _id: foreignWsId,
            ownerId: otherUserId,
            name: "Private Notes",
            description: "",
        })) as unknown as typeof Workspace.findById;

        const forbiddenGet = await fetch(
            `${baseUrl}/api/workspaces/${foreignWsId.toString()}`,
            { headers: { Authorization: `Bearer ${ownerToken}` } }
        );
        assert.equal(forbiddenGet.status, 403);

        const forbiddenPatch = await fetch(
            `${baseUrl}/api/workspaces/${foreignWsId.toString()}`,
            {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({ name: "Hacked" }),
            }
        );
        assert.equal(forbiddenPatch.status, 403);

        const forbiddenDelete = await fetch(
            `${baseUrl}/api/workspaces/${foreignWsId.toString()}`,
            {
                method: "DELETE",
                headers: { Authorization: `Bearer ${ownerToken}` },
            }
        );
        assert.equal(forbiddenDelete.status, 403);
    });

    it("updates and deletes an owned workspace", async () => {
        mockAuthUser(ownerId);
        const wsId = new mongoose.Types.ObjectId();
        const fakeWs = {
            _id: wsId,
            ownerId,
            name: "Old Name",
            description: "Old desc",
            createdAt: new Date(),
            updatedAt: new Date(),
            save: async () => fakeWs,
        };

        Workspace.findById = (async () => fakeWs) as unknown as typeof Workspace.findById;
        Workspace.findOneAndDelete = (async (filter: Record<string, unknown>) => {
            assert.equal(filter._id, wsId.toString());
            assert.equal(filter.ownerId, ownerId.toString());
            return fakeWs;
        }) as unknown as typeof Workspace.findOneAndDelete;
        DocumentModel.find = (() => ({
            select: async () => [],
        })) as unknown as typeof DocumentModel.find;
        DocumentModel.deleteMany = (async () => ({
            deletedCount: 0,
        })) as unknown as typeof DocumentModel.deleteMany;
        DocumentChunk.deleteMany = (async () => ({
            deletedCount: 0,
        })) as unknown as typeof DocumentChunk.deleteMany;
        Conversation.find = (() => ({
            select: async () => [],
        })) as unknown as typeof Conversation.find;
        Conversation.deleteMany = (async () => ({
            deletedCount: 0,
        })) as unknown as typeof Conversation.deleteMany;

        const patchRes = await fetch(`${baseUrl}/api/workspaces/${wsId.toString()}`, {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${ownerToken}`,
            },
            body: JSON.stringify({ name: "Updated Name" }),
        });
        assert.equal(patchRes.status, 200);
        const patchBody = (await patchRes.json()) as {
            workspace: { name: string };
        };
        assert.equal(patchBody.workspace.name, "Updated Name");

        const delRes = await fetch(`${baseUrl}/api/workspaces/${wsId.toString()}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${ownerToken}` },
        });
        assert.equal(delRes.status, 200);
    });
});
