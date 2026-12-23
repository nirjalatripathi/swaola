import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Conversation from "../src/models/Conversation.js";
import Message from "../src/models/Message.js";
import User from "../src/models/User.js";
import Workspace from "../src/models/Workspace.js";
import { LlmConfig } from "../src/config/llm.config.js";
import {
    chatInWorkspace,
    deleteUserConversation,
    formatConversation,
    formatMessage,
    getConversationWithMessages,
    listUserConversations,
} from "../src/services/chat.service.js";
import {
    GenerateAnswerInput,
    ILlmProvider,
    LlmProviderError,
} from "../src/services/llm/llmProvider.interface.js";
import AppError from "../src/utils/AppError.js";
import {
    buildCitationsFromChunks,
    buildGroundedUserPrompt,
    buildRagSystemInstruction,
    buildRetrievalQuery,
    parseGroundedAnswer,
    stripSourceMarkers,
} from "../src/utils/ragPrompt.js";

describe("Phase F Stage 3: Grounded RAG Prompt & Chat Service (Mocked)", () => {
    const originalUserFindById = User.findById;
    const originalWsFindById = Workspace.findById;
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
    const documentId = new mongoose.Types.ObjectId();
    const chunkId = new mongoose.Types.ObjectId();

    const baseConfig: LlmConfig = {
        provider: "gemini",
        model: "gemini-3.8-flash",
        geminiApiKey: "mock-key",
        maxOutputTokens: 512,
        timeoutMs: 10000,
        minSimilarityScore: 0.6,
        historyLimit: 6,
    };

    afterEach(() => {
        User.findById = originalUserFindById;
        Workspace.findById = originalWsFindById;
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

    const mockOwnedWorkspaceAndUser = (preferredLanguage: "en" | "ne" = "en") => {
        Workspace.findById = (async (id: string) =>
            id === workspaceId.toString()
                ? { _id: workspaceId, ownerId, name: "OS" }
                : null) as unknown as typeof Workspace.findById;
        User.findById = (() => ({
            select: async () => ({ _id: ownerId, preferredLanguage }),
        })) as unknown as typeof User.findById;
    };

    it("builds grounded prompts, rewrites short follow-up retrieval queries, and builds deterministic citations", () => {
        const sys = buildRagSystemInstruction("en");
        assert.match(sys, /ONLY using facts explicitly supported/i);
        assert.match(sys, /Never invent document names/i);

        const sampleChunks = [
            {
                chunkId: chunkId.toString(),
                documentId: documentId.toString(),
                documentName: "os-notes.pdf",
                workspaceId: workspaceId.toString(),
                pageNumber: 5,
                chunkIndex: 1,
                text: "A process is a program in execution.",
                score: 0.88,
            },
        ];

        const prompt = buildGroundedUserPrompt("What is a process?", sampleChunks);
        assert.match(prompt, /\[Source 1 \| Document: os-notes\.pdf \| Page: 5\]/);
        assert.match(prompt, /A process is a program in execution\./);

        const followUpQuery = buildRetrievalQuery("Explain that in simple terms", [
            { role: "user", content: "What is virtual memory?" },
            { role: "assistant", content: "Virtual memory maps virtual pages to frames." },
        ]);
        assert.match(followUpQuery, /What is virtual memory\?/);
        assert.match(followUpQuery, /Explain that in simple terms/);

        // Deduplicates repeated chunk IDs
        const citations = buildCitationsFromChunks([...sampleChunks, ...sampleChunks]);
        assert.equal(citations.length, 1);
        assert.equal(citations[0].documentName, "os-notes.pdf");
        assert.equal(citations[0].pageNumber, 5);

        const insufficient = parseGroundedAnswer(
            "[INSUFFICIENT_EVIDENCE] [Source 1] mentions memory, not the specific question.",
            sampleChunks
        );
        assert.equal(insufficient.insufficientEvidence, true);
        assert.deepEqual(insufficient.citations, []);
        assert.equal(/\[Source\s*\d+\]/i.test(insufficient.answerText), false);
        assert.equal(
            insufficient.answerText,
            "mentions memory, not the specific question."
        );

        // Matches citations specifically to referenced [Source N] markers
        const chunk2Id = new mongoose.Types.ObjectId();
        const twoChunks = [
            ...sampleChunks,
            {
                chunkId: chunk2Id.toString(),
                documentId: documentId.toString(),
                documentName: "os-notes-ch2.pdf",
                workspaceId: workspaceId.toString(),
                pageNumber: 12,
                chunkIndex: 2,
                text: "Threads share process address space.",
                score: 0.85,
            },
        ];

        const selective = parseGroundedAnswer(
            "Threads share memory within a process [Source 2].",
            twoChunks
        );
        assert.equal(selective.insufficientEvidence, false);
        assert.equal(selective.citations.length, 1);
        assert.equal(selective.citations[0].documentName, "os-notes-ch2.pdf");
        assert.equal(selective.citations[0].pageNumber, 12);

        // stripSourceMarkers cleans up multi-source tags
        assert.equal(
            stripSourceMarkers("Paging uses frames [Source 1, Source 2]."),
            "Paging uses frames."
        );
    });

    it("serializes conversation and message IDs as primitive strings", () => {
        const convId = new mongoose.Types.ObjectId();
        const msgId = new mongoose.Types.ObjectId();
        const convDoc = new Conversation({
            _id: convId,
            ownerId,
            workspaceId,
            title: "String ID test",
        });
        const formattedConv = formatConversation(convDoc);
        assert.equal(typeof formattedConv.id, "string");
        assert.equal(typeof formattedConv.ownerId, "string");
        assert.equal(typeof formattedConv.workspaceId, "string");
        assert.equal(formattedConv.id, convId.toString());
        assert.equal(formattedConv.ownerId, ownerId.toString());
        assert.equal(formattedConv.workspaceId, workspaceId.toString());

        const msgDoc = new Message({
            _id: msgId,
            conversationId: convId,
            ownerId,
            role: "assistant",
            content: "Answer",
            citations: [
                {
                    documentId,
                    documentName: "notes.pdf",
                    pageNumber: 3,
                    chunkId,
                },
            ],
        });
        const formattedMsg = formatMessage(msgDoc);
        assert.equal(typeof formattedMsg.id, "string");
        assert.equal(typeof formattedMsg.conversationId, "string");
        assert.equal(typeof formattedMsg.citations[0].documentId, "string");
        assert.equal(typeof formattedMsg.citations[0].chunkId, "string");

        // Throws explicit 500 error instead of returning empty strings for missing/plain-object IDs
        assert.throws(
            () =>
                formatConversation({
                    _id: undefined,
                    ownerId,
                    workspaceId,
                    title: "Broken",
                } as never),
            (err: unknown) =>
                err instanceof AppError &&
                err.statusCode === 500 &&
                /conversation\.id/.test(err.message)
        );

        assert.throws(
            () =>
                formatConversation({
                    _id: convId,
                    ownerId: {},
                    workspaceId,
                    title: "Broken",
                } as never),
            (err: unknown) =>
                err instanceof AppError &&
                err.statusCode === 500 &&
                /conversation\.ownerId/.test(err.message)
        );

        assert.throws(
            () =>
                formatMessage({
                    _id: msgId,
                    conversationId: "",
                    role: "user",
                    content: "Broken",
                    citations: [],
                } as never),
            (err: unknown) =>
                err instanceof AppError &&
                err.statusCode === 500 &&
                /message\.conversationId/.test(err.message)
        );
    });

    it("starts a new conversation with grounded answer and citations from retrieved chunks", async () => {
        mockOwnedWorkspaceAndUser("en");
        const convId = new mongoose.Types.ObjectId();

        Conversation.create = (async (payload: Record<string, unknown>) => ({
            _id: convId,
            ...payload,
            createdAt: new Date(),
            updatedAt: new Date(),
        })) as unknown as typeof Conversation.create;

        const savedMessages: Array<Record<string, unknown>> = [];
        Message.create = (async (payload: Record<string, unknown>) => {
            const doc = {
                _id: new mongoose.Types.ObjectId(),
                ...payload,
                createdAt: new Date(),
            };
            savedMessages.push(doc);
            return doc;
        }) as unknown as typeof Message.create;

        let capturedLlmInput: GenerateAnswerInput | undefined;
        const mockLlm: ILlmProvider = {
            providerName: "gemini",
            modelName: "gemini-3.8-flash",
            generateAnswer: async (input) => {
                capturedLlmInput = input;
                return {
                    text: "A deadlock occurs when four Coffman conditions hold [Source 1].",
                    model: "gemini-3.8-flash",
                };
            },
        };

        const result = await chatInWorkspace(
            {
                workspaceId: workspaceId.toString(),
                ownerId: ownerId.toString(),
                question: "What causes a deadlock?",
            },
            {
                llmConfig: baseConfig,
                llmProvider: mockLlm,
                baseDelayMs: 0,
                searchFn: async () => ({
                    query: "What causes a deadlock?",
                    topK: 5,
                    model: "gemini-embedding-001",
                    dimensions: 768,
                    total: 1,
                    results: [
                        {
                            chunkId: chunkId.toString(),
                            documentId: documentId.toString(),
                            documentName: "deadlocks.pdf",
                            workspaceId: workspaceId.toString(),
                            pageNumber: 9,
                            chunkIndex: 3,
                            text: "Deadlock requires mutual exclusion, hold and wait, no preemption, and circular wait.",
                            score: 0.91,
                        },
                    ],
                }),
            }
        );

        assert.equal(result.insufficientEvidence, false);
        assert.equal(result.citations.length, 1);
        assert.equal(result.citations[0].documentName, "deadlocks.pdf");
        assert.equal(result.citations[0].pageNumber, 9);
        assert.equal(result.conversation.title, "What causes a deadlock?");
        assert.equal(savedMessages.length, 2);
        assert.equal(savedMessages[0].role, "user");
        assert.equal(savedMessages[1].role, "assistant");
        assert.ok(capturedLlmInput);
        assert.match(capturedLlmInput.messages[0].content, /deadlocks\.pdf/);
    });

    it("short-circuits without calling LLM when chunks fall below configurable minSimilarityScore", async () => {
        mockOwnedWorkspaceAndUser("ne");
        const convId = new mongoose.Types.ObjectId();

        Conversation.create = (async (payload: Record<string, unknown>) => ({
            _id: convId,
            ...payload,
            createdAt: new Date(),
            updatedAt: new Date(),
        })) as unknown as typeof Conversation.create;

        Message.create = (async (payload: Record<string, unknown>) => ({
            _id: new mongoose.Types.ObjectId(),
            ...payload,
            createdAt: new Date(),
        })) as unknown as typeof Message.create;

        let llmCalled = false;
        const mockLlm: ILlmProvider = {
            providerName: "gemini",
            modelName: "gemini-3.8-flash",
            generateAnswer: async () => {
                llmCalled = true;
                return { text: "Should not be called", model: "gemini-3.8-flash" };
            },
        };

        const result = await chatInWorkspace(
            {
                workspaceId: workspaceId.toString(),
                ownerId: ownerId.toString(),
                question: "What is quantum entanglement?",
            },
            {
                llmConfig: { ...baseConfig, minSimilarityScore: 0.75 },
                llmProvider: mockLlm,
                searchFn: async () => ({
                    query: "What is quantum entanglement?",
                    topK: 5,
                    model: "gemini-embedding-001",
                    dimensions: 768,
                    total: 1,
                    results: [
                        {
                            chunkId: chunkId.toString(),
                            documentId: documentId.toString(),
                            documentName: "os-notes.pdf",
                            workspaceId: workspaceId.toString(),
                            pageNumber: 1,
                            chunkIndex: 0,
                            text: "Operating systems manage hardware.",
                            score: 0.52,
                        },
                    ],
                }),
            }
        );

        assert.equal(llmCalled, false);
        assert.equal(result.insufficientEvidence, true);
        assert.deepEqual(result.citations, []);
        assert.equal(result.modelUsed, null);
    });

    it("loads conversation history for follow-ups and avoids saving orphan messages if LLM fails", async () => {
        mockOwnedWorkspaceAndUser("en");
        const convId = new mongoose.Types.ObjectId();
        let saveCalled = false;

        const existingConv = {
            _id: convId,
            ownerId,
            workspaceId,
            title: "OS Basics",
            createdAt: new Date(),
            updatedAt: new Date(),
            save: async () => {
                saveCalled = true;
                return existingConv;
            },
        };

        Conversation.findById = (async () => existingConv) as unknown as typeof Conversation.findById;
        Message.find = (() => ({
            sort: () => ({
                limit: async () => [
                    { role: "assistant", content: "Paging divides memory into frames." },
                    { role: "user", content: "What is paging?" },
                ],
            }),
        })) as unknown as typeof Message.find;

        let msgCreateCount = 0;
        Message.create = (async (payload: Record<string, unknown>) => {
            msgCreateCount += 1;
            return {
                _id: new mongoose.Types.ObjectId(),
                ...payload,
                createdAt: new Date(),
            };
        }) as unknown as typeof Message.create;

        let receivedSearchQuery = "";
        let capturedHistoryTurns: Array<{ role: string; content: string }> = [];
        let failLlm = true;

        const flakyLlm: ILlmProvider = {
            providerName: "gemini",
            modelName: "gemini-3.8-flash",
            generateAnswer: async (input) => {
                capturedHistoryTurns = input.messages;
                if (failLlm) {
                    throw new LlmProviderError("Rate limited", {
                        provider: "gemini",
                        statusCode: 429,
                        retryable: true,
                    });
                }
                return {
                    text: "For example, a 4KB page table maps logical pages to frames.",
                    model: "gemini-3.8-flash",
                };
            },
        };

        // Mock prior assistant message containing [Source 1]
        Message.find = (() => ({
            sort: () => ({
                limit: async () => [
                    {
                        role: "assistant",
                        content: "Paging divides memory into frames [Source 1].",
                    },
                    { role: "user", content: "What is paging?" },
                ],
            }),
        })) as unknown as typeof Message.find;

        // Failure on LLM does not save orphan messages
        await assert.rejects(
            () =>
                chatInWorkspace(
                    {
                        workspaceId: workspaceId.toString(),
                        ownerId: ownerId.toString(),
                        conversationId: convId.toString(),
                        question: "Give me an example",
                    },
                    {
                        llmConfig: baseConfig,
                        llmProvider: flakyLlm,
                        maxRetries: 1,
                        baseDelayMs: 0,
                        searchFn: async (params) => {
                            receivedSearchQuery = params.query;
                            return {
                                query: params.query,
                                topK: 5,
                                model: "gemini-embedding-001",
                                dimensions: 768,
                                total: 1,
                                results: [
                                    {
                                        chunkId: chunkId.toString(),
                                        documentId: documentId.toString(),
                                        documentName: "memory.pdf",
                                        workspaceId: workspaceId.toString(),
                                        pageNumber: 3,
                                        chunkIndex: 0,
                                        text: "4KB page size example.",
                                        score: 0.85,
                                    },
                                ],
                            };
                        },
                    }
                ),
            (err: unknown) => err instanceof AppError && err.statusCode === 429
        );
        assert.equal(msgCreateCount, 0);
        assert.equal(saveCalled, false);

        // Retry succeeds with prior history included in LLM messages
        failLlm = false;
        const followUpRes = await chatInWorkspace(
            {
                workspaceId: workspaceId.toString(),
                ownerId: ownerId.toString(),
                conversationId: convId.toString(),
                question: "Give me an example",
            },
            {
                llmConfig: baseConfig,
                llmProvider: flakyLlm,
                maxRetries: 0,
                baseDelayMs: 0,
                searchFn: async (params) => {
                    receivedSearchQuery = params.query;
                    return {
                        query: params.query,
                        topK: 5,
                        model: "gemini-embedding-001",
                        dimensions: 768,
                        total: 1,
                        results: [
                            {
                                chunkId: chunkId.toString(),
                                documentId: documentId.toString(),
                                documentName: "memory.pdf",
                                workspaceId: workspaceId.toString(),
                                pageNumber: 3,
                                chunkIndex: 0,
                                text: "4KB page size example.",
                                score: 0.85,
                            },
                        ],
                    };
                },
            }
        );

        assert.match(receivedSearchQuery, /What is paging\?/);
        assert.equal(capturedHistoryTurns.length, 3); // 2 history turns + 1 grounded question
        assert.equal(
            /\[Source\s*\d+\]/i.test(capturedHistoryTurns[1].content),
            false
        );
        assert.equal(saveCalled, true);
        assert.equal(msgCreateCount, 2);
        assert.equal(followUpRes.citations[0].pageNumber, 3);
    });

    it("enforces conversation ownership on list, detail, and delete", async () => {
        const convId = new mongoose.Types.ObjectId();

        Conversation.findById = (async () => ({
            _id: convId,
            ownerId: otherUserId,
            workspaceId,
        })) as unknown as typeof Conversation.findById;

        await assert.rejects(
            () =>
                getConversationWithMessages(
                    convId.toString(),
                    ownerId.toString(),
                    { page: 1, limit: 20 }
                ),
            (err: unknown) => err instanceof AppError && err.statusCode === 403
        );

        await assert.rejects(
            () => deleteUserConversation(convId.toString(), ownerId.toString()),
            (err: unknown) => err instanceof AppError && err.statusCode === 403
        );

        // Listing with workspace filter checks workspace ownership
        Workspace.findById = (async () => ({
            _id: workspaceId,
            ownerId,
        })) as unknown as typeof Workspace.findById;
        Conversation.find = (() => ({
            sort: () => ({
                skip: () => ({
                    limit: async () => [],
                }),
            }),
        })) as unknown as typeof Conversation.find;
        Conversation.countDocuments = (async () => 0) as unknown as typeof Conversation.countDocuments;

        const listRes = await listUserConversations(ownerId.toString(), {
            page: 1,
            limit: 10,
            workspaceId: workspaceId.toString(),
        });
        assert.equal(listRes.conversations.length, 0);
        assert.equal(listRes.pagination.total, 0);
    });
});
