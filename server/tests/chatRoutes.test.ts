import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import app from "../src/app.js";
import Conversation from "../src/models/Conversation.js";
import DocumentChunk from "../src/models/DocumentChunk.js";
import DocumentModel from "../src/models/Document.js";
import Message from "../src/models/Message.js";
import User from "../src/models/User.js";
import Workspace from "../src/models/Workspace.js";
import { workspaceChatSchema } from "../src/validators/chat.validation.js";

describe("Phase F Stage 4: RAG Chat & Conversation HTTP Routes (Mocked)", () => {
    let server: http.Server;
    let baseUrl: string;
    const originalJwtSecret = process.env.JWT_SECRET;
    const originalGeminiKey = process.env.GEMINI_API_KEY;
    const originalMinScore = process.env.RAG_MIN_SIMILARITY_SCORE;
    const originalFetch = globalThis.fetch;

    const originalUserFindById = User.findById;
    const originalWsFindById = Workspace.findById;
    const originalDocFindById = DocumentModel.findById;
    const originalChunkAggregate = DocumentChunk.aggregate;
    const originalConvFindById = Conversation.findById;
    const originalConvCreate = Conversation.create;
    const originalConvFind = Conversation.find;
    const originalConvCount = Conversation.countDocuments;
    const originalConvDelete = Conversation.findOneAndDelete;
    const originalMsgFind = Message.find;
    const originalMsgCreate = Message.create;
    const originalMsgCount = Message.countDocuments;
    const originalMsgDeleteMany = Message.deleteMany;

    const ownerId = new mongoose.Types.ObjectId();
    const otherUserId = new mongoose.Types.ObjectId();
    const workspaceId = new mongoose.Types.ObjectId();
    const otherWorkspaceId = new mongoose.Types.ObjectId();
    const documentId = new mongoose.Types.ObjectId();
    const chunkId = new mongoose.Types.ObjectId();
    let ownerToken = "";

    before(async () => {
        process.env.JWT_SECRET = "test-secret-for-rag-chat-routes";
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
        if (originalGeminiKey === undefined) {
            delete process.env.GEMINI_API_KEY;
        } else {
            process.env.GEMINI_API_KEY = originalGeminiKey;
        }

        if (originalMinScore === undefined) {
            delete process.env.RAG_MIN_SIMILARITY_SCORE;
        } else {
            process.env.RAG_MIN_SIMILARITY_SCORE = originalMinScore;
        }

        globalThis.fetch = originalFetch;

        User.findById = originalUserFindById;
        Workspace.findById = originalWsFindById;
        DocumentModel.findById = originalDocFindById;
        DocumentChunk.aggregate = originalChunkAggregate;
        Conversation.findById = originalConvFindById;
        Conversation.create = originalConvCreate;
        Conversation.find = originalConvFind;
        Conversation.countDocuments = originalConvCount;
        Conversation.findOneAndDelete = originalConvDelete;
        Message.find = originalMsgFind;
        Message.create = originalMsgCreate;
        Message.countDocuments = originalMsgCount;
        Message.deleteMany = originalMsgDeleteMany;
    });

    after(async () => {
        process.env.JWT_SECRET = originalJwtSecret;
        await new Promise<void>((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
        });
    });

    const mockAuthAndWorkspaces = () => {
        User.findById = (() => ({
            select: async () => ({
                _id: ownerId,
                tokenVersion: 0,
                preferredLanguage: "en",
            }),
        })) as unknown as typeof User.findById;

        Workspace.findById = (async (id: string) => {
            if (id === workspaceId.toString()) {
                return { _id: workspaceId, ownerId, name: "Computer Networks" };
            }
            if (id === otherWorkspaceId.toString()) {
                return {
                    _id: otherWorkspaceId,
                    ownerId: otherUserId,
                    name: "Foreign Workspace",
                };
            }
            return null;
        }) as unknown as typeof Workspace.findById;
    };

    const mockGeminiFetch = (answerText: string) => {
        process.env.GEMINI_API_KEY = "mock-gemini-key-for-routes";
        globalThis.fetch = (async (input, init) => {
            const url = typeof input === "string" ? input : input.toString();
            if (url.includes("generativelanguage.googleapis.com")) {
                if (url.endsWith(":embedContent")) {
                    return new Response(
                        JSON.stringify({
                            embedding: { values: new Array(768).fill(0.4) },
                        }),
                        {
                            status: 200,
                            headers: { "Content-Type": "application/json" },
                        }
                    );
                }

                if (url.endsWith(":generateContent")) {
                    return new Response(
                        JSON.stringify({
                            candidates: [
                                {
                                    content: { parts: [{ text: answerText }] },
                                    finishReason: "STOP",
                                },
                            ],
                        }),
                        {
                            status: 200,
                            headers: { "Content-Type": "application/json" },
                        }
                    );
                }
            }

            return originalFetch(input, init);
        }) as typeof fetch;
    };

    it("validates workspaceChatSchema inputs and rejects unknown keys strictly", () => {
        assert.equal(workspaceChatSchema.safeParse({ question: "  " }).success, false);
        assert.equal(
            workspaceChatSchema.safeParse({
                question: "What is TCP?",
                conversationId: "bad-id",
            }).success,
            false
        );
        assert.equal(
            workspaceChatSchema.safeParse({
                question: "What is TCP?",
                conversation_id: new mongoose.Types.ObjectId().toString(),
            }).success,
            false
        );
        assert.equal(
            workspaceChatSchema.safeParse({
                question: "What is TCP?",
                topK: 25,
            }).success,
            false
        );
    });

    it("enforces auth, validation, and workspace ownership on POST /api/workspaces/:id/chat", async () => {
        const unauthRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/chat`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ question: "What is TCP?" }),
            }
        );
        assert.equal(unauthRes.status, 401);

        mockAuthAndWorkspaces();

        const badInputRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/chat`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({ question: "" }),
            }
        );
        assert.equal(badInputRes.status, 400);

        const foreignWsRes = await fetch(
            `${baseUrl}/api/workspaces/${otherWorkspaceId.toString()}/chat`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({ question: "What is TCP?" }),
            }
        );
        assert.equal(foreignWsRes.status, 403);
    });

    it("creates a new RAG chat with citations, supports follow-up, and handles insufficient evidence", async () => {
        mockAuthAndWorkspaces();
        mockGeminiFetch(
            "TCP uses a three-way handshake (SYN, SYN-ACK, ACK) to establish connections [Source 1]."
        );

        const convId = new mongoose.Types.ObjectId();
        const convRecord = {
            _id: convId,
            ownerId,
            workspaceId,
            title: "Explain the TCP three-way handshake",
            createdAt: new Date(),
            updatedAt: new Date(),
            save: async () => convRecord,
        };

        let convCreateCount = 0;
        let convFindByIdArg: string | undefined;

        Conversation.create = (async () => {
            convCreateCount += 1;
            return convRecord;
        }) as unknown as typeof Conversation.create;
        Message.create = (async (payload: Record<string, unknown>) => ({
            _id: new mongoose.Types.ObjectId(),
            ...payload,
            createdAt: new Date(),
        })) as unknown as typeof Message.create;

        DocumentChunk.aggregate = (async () => [
            {
                _id: chunkId,
                documentId,
                documentName: "networks-ch3.pdf",
                workspaceId,
                pageNumber: 18,
                chunkIndex: 4,
                text: "The TCP three-way handshake exchanges SYN, SYN-ACK, and ACK segments.",
                score: 0.92,
            },
        ]) as unknown as typeof DocumentChunk.aggregate;

        // 1. Start new conversation -> 201 with explicit string IDs
        const chatRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/chat`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({
                    question: "Explain the TCP three-way handshake",
                    topK: 4,
                }),
            }
        );
        assert.equal(chatRes.status, 201);
        assert.equal(convCreateCount, 1);
        const chatBody = (await chatRes.json()) as {
            success: boolean;
            conversation: { id: string; ownerId: string; workspaceId: string };
            userMessage: { conversationId: string };
            assistantMessage: { content: string };
            citations: Array<{ documentName: string; pageNumber: number }>;
            insufficientEvidence: boolean;
        };
        assert.equal(chatBody.success, true);
        assert.equal(chatBody.conversation.id, convId.toString());
        assert.equal(chatBody.conversation.ownerId, ownerId.toString());
        assert.equal(chatBody.conversation.workspaceId, workspaceId.toString());
        assert.equal(chatBody.userMessage.conversationId, convId.toString());
        assert.equal(chatBody.insufficientEvidence, false);
        assert.equal(chatBody.citations.length, 1);
        assert.equal(chatBody.citations[0].documentName, "networks-ch3.pdf");
        assert.equal(chatBody.citations[0].pageNumber, 18);

        // Unknown key like conversation_id is rejected with 400 (not silently creating a new conversation)
        const typoKeyRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/chat`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({
                    question: "Follow up?",
                    conversation_id: convId.toString(),
                }),
            }
        );
        assert.equal(typoKeyRes.status, 400);
        assert.equal(convCreateCount, 1);

        // 2. Follow-up question using returned conversationId reuses the SAME conversation (no second create)
        Conversation.findById = (async (id: string) => {
            convFindByIdArg = id;
            return convRecord;
        }) as unknown as typeof Conversation.findById;
        Message.find = (() => ({
            sort: () => ({
                limit: async () => [
                    {
                        role: "assistant",
                        content: chatBody.assistantMessage.content,
                    },
                    {
                        role: "user",
                        content: "Explain the TCP three-way handshake",
                    },
                ],
            }),
        })) as unknown as typeof Message.find;

        const followUpRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/chat`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({
                    question: "What happens in the final step?",
                    conversationId: chatBody.userMessage.conversationId,
                }),
            }
        );
        assert.equal(followUpRes.status, 200);
        assert.equal(convFindByIdArg, convId.toString());
        assert.equal(convCreateCount, 1);
        const followUpBody = (await followUpRes.json()) as {
            conversation: { id: string };
            userMessage: { conversationId: string };
        };
        assert.equal(followUpBody.conversation.id, convId.toString());
        assert.equal(followUpBody.userMessage.conversationId, convId.toString());

        // 3. Insufficient evidence when score is below configured threshold
        process.env.RAG_MIN_SIMILARITY_SCORE = "0.95";
        const lowScoreRes = await fetch(
            `${baseUrl}/api/workspaces/${workspaceId.toString()}/chat`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${ownerToken}`,
                },
                body: JSON.stringify({
                    question: "Something unrelated",
                    conversationId: convId.toString(),
                }),
            }
        );
        assert.equal(lowScoreRes.status, 200);
        const lowScoreBody = (await lowScoreRes.json()) as {
            insufficientEvidence: boolean;
            citations: unknown[];
        };
        assert.equal(lowScoreBody.insufficientEvidence, true);
        assert.deepEqual(lowScoreBody.citations, []);
    });

    it("supports listing, fetching, and deleting conversations with ownership enforcement", async () => {
        mockAuthAndWorkspaces();
        const convId = new mongoose.Types.ObjectId();

        Conversation.find = (() => ({
            sort: () => ({
                skip: () => ({
                    limit: async () => [
                        {
                            _id: convId,
                            ownerId,
                            workspaceId,
                            title: "TCP Handshake",
                            createdAt: new Date(),
                            updatedAt: new Date(),
                        },
                    ],
                }),
            }),
        })) as unknown as typeof Conversation.find;
        Conversation.countDocuments = (async () => 1) as unknown as typeof Conversation.countDocuments;

        const listRes = await fetch(
            `${baseUrl}/api/conversations?workspaceId=${workspaceId.toString()}&page=1&limit=10`,
            { headers: { Authorization: `Bearer ${ownerToken}` } }
        );
        assert.equal(listRes.status, 200);
        const listBody = (await listRes.json()) as {
            conversations: Array<{ title: string }>;
            pagination: { total: number };
        };
        assert.equal(listBody.conversations.length, 1);
        assert.equal(listBody.pagination.total, 1);

        // Foreign conversation -> 403
        Conversation.findById = (async () => ({
            _id: convId,
            ownerId: otherUserId,
            workspaceId,
        })) as unknown as typeof Conversation.findById;

        const forbiddenDetail = await fetch(
            `${baseUrl}/api/conversations/${convId.toString()}`,
            { headers: { Authorization: `Bearer ${ownerToken}` } }
        );
        assert.equal(forbiddenDetail.status, 403);

        // Owned conversation detail & delete -> 200
        Conversation.findById = (async () => ({
            _id: convId,
            ownerId,
            workspaceId,
            title: "TCP Handshake",
            createdAt: new Date(),
            updatedAt: new Date(),
        })) as unknown as typeof Conversation.findById;

        Message.find = (() => ({
            sort: () => ({
                skip: () => ({
                    limit: async () => [
                        {
                            _id: new mongoose.Types.ObjectId(),
                            conversationId: convId,
                            role: "user",
                            content: "What is TCP?",
                            citations: [],
                            insufficientEvidence: false,
                            createdAt: new Date(),
                        },
                    ],
                }),
            }),
        })) as unknown as typeof Message.find;
        Message.countDocuments = (async () => 1) as unknown as typeof Message.countDocuments;

        const detailRes = await fetch(
            `${baseUrl}/api/conversations/${convId.toString()}`,
            { headers: { Authorization: `Bearer ${ownerToken}` } }
        );
        assert.equal(detailRes.status, 200);
        const detailBody = (await detailRes.json()) as {
            messages: Array<{ content: string }>;
        };
        assert.equal(detailBody.messages.length, 1);

        let deletedMessages = false;
        Message.deleteMany = (async () => {
            deletedMessages = true;
            return { deletedCount: 1 };
        }) as unknown as typeof Message.deleteMany;
        Conversation.findOneAndDelete = (async () => ({
            _id: convId,
        })) as unknown as typeof Conversation.findOneAndDelete;

        const deleteRes = await fetch(
            `${baseUrl}/api/conversations/${convId.toString()}`,
            {
                method: "DELETE",
                headers: { Authorization: `Bearer ${ownerToken}` },
            }
        );
        assert.equal(deleteRes.status, 200);
        assert.equal(deletedMessages, true);
    });
});
