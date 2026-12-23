import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Conversation from "../src/models/Conversation.js";
import Message from "../src/models/Message.js";
import Workspace from "../src/models/Workspace.js";
import DocumentModel from "../src/models/Document.js";
import DocumentChunk from "../src/models/DocumentChunk.js";
import { deleteWorkspace } from "../src/services/workspace.service.js";

describe("Phase F Stage 1: Conversation & Message Models", () => {
    const originalWsFindById = Workspace.findById;
    const originalWsDelete = Workspace.findOneAndDelete;
    const originalDocFind = DocumentModel.find;
    const originalDocDeleteMany = DocumentModel.deleteMany;
    const originalChunkDeleteMany = DocumentChunk.deleteMany;
    const originalConvFind = Conversation.find;
    const originalConvDeleteMany = Conversation.deleteMany;
    const originalMsgDeleteMany = Message.deleteMany;

    afterEach(() => {
        Workspace.findById = originalWsFindById;
        Workspace.findOneAndDelete = originalWsDelete;
        DocumentModel.find = originalDocFind;
        DocumentModel.deleteMany = originalDocDeleteMany;
        DocumentChunk.deleteMany = originalChunkDeleteMany;
        Conversation.find = originalConvFind;
        Conversation.deleteMany = originalConvDeleteMany;
        Message.deleteMany = originalMsgDeleteMany;
    });

    it("validates Conversation required fields, title length, and indexes", () => {
        const invalid = new Conversation({ title: "" });
        const err = invalid.validateSync();
        assert.ok(err);
        assert.ok(err.errors.ownerId);
        assert.ok(err.errors.workspaceId);
        assert.ok(err.errors.title);

        const tooLong = new Conversation({
            ownerId: new mongoose.Types.ObjectId(),
            workspaceId: new mongoose.Types.ObjectId(),
            title: "a".repeat(121),
        });
        assert.ok(tooLong.validateSync()?.errors.title);

        const valid = new Conversation({
            ownerId: new mongoose.Types.ObjectId(),
            workspaceId: new mongoose.Types.ObjectId(),
            title: "  Database Normalization Q&A  ",
        });
        assert.equal(valid.validateSync(), undefined);
        assert.equal(valid.title, "Database Normalization Q&A");

        const indexes = Conversation.schema.indexes();
        assert.equal(
            indexes.some(
                ([fields]) => fields.ownerId === 1 && fields.updatedAt === -1
            ),
            true
        );
    });

    it("validates Message roles, citations, defaults, and indexes", () => {
        const invalidRole = new Message({
            conversationId: new mongoose.Types.ObjectId(),
            ownerId: new mongoose.Types.ObjectId(),
            role: "system",
            content: "Hello",
        });
        assert.ok(invalidRole.validateSync()?.errors.role);

        const badCitation = new Message({
            conversationId: new mongoose.Types.ObjectId(),
            ownerId: new mongoose.Types.ObjectId(),
            role: "assistant",
            content: "Answer",
            citations: [
                {
                    documentId: new mongoose.Types.ObjectId(),
                    documentName: "notes.pdf",
                    pageNumber: 0,
                    chunkId: new mongoose.Types.ObjectId(),
                },
            ],
        });
        assert.ok(badCitation.validateSync());

        const validUserMsg = new Message({
            conversationId: new mongoose.Types.ObjectId(),
            ownerId: new mongoose.Types.ObjectId(),
            role: "user",
            content: "What is BCNF?",
        });
        assert.equal(validUserMsg.validateSync(), undefined);
        assert.deepEqual(validUserMsg.citations, []);
        assert.equal(validUserMsg.insufficientEvidence, false);

        const validAssistantMsg = new Message({
            conversationId: new mongoose.Types.ObjectId(),
            ownerId: new mongoose.Types.ObjectId(),
            role: "assistant",
            content: "BCNF strengthens 3NF.",
            citations: [
                {
                    documentId: new mongoose.Types.ObjectId(),
                    documentName: "dbms.pdf",
                    pageNumber: 12,
                    chunkId: new mongoose.Types.ObjectId(),
                    score: 0.91,
                },
            ],
        });
        assert.equal(validAssistantMsg.validateSync(), undefined);
        assert.equal(validAssistantMsg.citations.length, 1);
        assert.equal(validAssistantMsg.citations[0].pageNumber, 12);

        const indexes = Message.schema.indexes();
        assert.equal(
            indexes.some(
                ([fields]) =>
                    fields.conversationId === 1 && fields.createdAt === 1
            ),
            true
        );
    });

    it("deleteWorkspace cascades cleanup to conversations and messages", async () => {
        const ownerId = new mongoose.Types.ObjectId();
        const workspaceId = new mongoose.Types.ObjectId();
        const convId = new mongoose.Types.ObjectId();

        Workspace.findById = (async () => ({
            _id: workspaceId,
            ownerId,
        })) as unknown as typeof Workspace.findById;
        Workspace.findOneAndDelete = (async () => ({
            _id: workspaceId,
        })) as unknown as typeof Workspace.findOneAndDelete;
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
            select: async () => [{ _id: convId }],
        })) as unknown as typeof Conversation.find;

        let deletedMsgFilter: Record<string, unknown> | undefined;
        let deletedConvFilter: Record<string, unknown> | undefined;

        Message.deleteMany = (async (filter: Record<string, unknown>) => {
            deletedMsgFilter = filter;
            return { deletedCount: 2 };
        }) as unknown as typeof Message.deleteMany;

        Conversation.deleteMany = (async (filter: Record<string, unknown>) => {
            deletedConvFilter = filter;
            return { deletedCount: 1 };
        }) as unknown as typeof Conversation.deleteMany;

        await deleteWorkspace(workspaceId.toString(), ownerId.toString());

        assert.deepEqual(deletedMsgFilter, {
            conversationId: { $in: [convId] },
            ownerId: ownerId.toString(),
        });
        assert.deepEqual(deletedConvFilter, {
            workspaceId: workspaceId.toString(),
            ownerId: ownerId.toString(),
        });
    });
});
