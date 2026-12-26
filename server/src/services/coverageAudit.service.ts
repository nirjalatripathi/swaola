import mongoose from "mongoose";
import { getEmbeddingConfig } from "../config/embedding.config.js";
import { getLlmConfig } from "../config/llm.config.js";
import CoverageAudit, {
    CoverageAuditStatus,
    CoverageDocumentScope,
    ICoverageAudit,
    IDocumentSnapshot,
} from "../models/CoverageAudit.js";
import CoverageResult, {
    ICoverageResult,
    IVerifiedEvidenceItem,
    TopicCoverageStatus,
} from "../models/CoverageResult.js";
import DocumentModel from "../models/Document.js";
import DocumentChunk from "../models/DocumentChunk.js";
import Syllabus from "../models/Syllabus.js";
import AppError from "../utils/AppError.js";
import {
    buildCoverageAuditSystemInstruction,
    buildCoverageTopicEvaluationPrompt,
    buildEvidenceSnippet,
    computeCoverageAuditInputHash,
    COVERAGE_AUDIT_PROMPT_VERSION,
    CoverageCandidateChunk,
    FlattenedSyllabusTopic,
    flattenSyllabusTopics,
} from "../utils/coveragePrompt.js";
import { callLlmForStructuredJson } from "../utils/llmJson.js";
import { logger } from "../utils/logger.js";
import {
    aiTopicCoverageJudgmentSchema,
    CoverageAuditListQueryInput,
    CoverageResultsQueryInput,
    CreateCoverageAuditInput,
    OverrideCoverageResultInput,
} from "../validators/coverageAudit.validation.js";
import { verifyDocumentOwnership } from "./document.service.js";
import {
    EmbeddingService,
    embeddingService as defaultEmbeddingService,
} from "./embedding/embedding.service.js";
import { createLlmProvider } from "./llm/llmProvider.factory.js";
import { ILlmProvider } from "./llm/llmProvider.interface.js";
import { semanticSearch } from "./semanticSearch.service.js";
import { verifySyllabusOwnership } from "./syllabus.service.js";
import { verifyWorkspaceOwnership } from "./workspace.service.js";

const DEFAULT_AUDIT_TOP_K = 5;
const DEFAULT_MAX_TOPICS_PER_AUDIT = 80;
const DEFAULT_AUDIT_TOPIC_DELAY_MS = 100;

const parseBoundedIntEnv = (
    raw: string | undefined,
    fallback: number,
    min: number,
    max: number
): number => {
    if (!raw || !raw.trim()) {
        return fallback;
    }
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
        return fallback;
    }
    return parsed;
};

const sleep = (ms: number): Promise<void> =>
    ms <= 0
        ? Promise.resolve()
        : new Promise((resolve) => setTimeout(resolve, ms));

const formatRequiredId = (value: unknown, fieldName: string): string => {
    if (typeof value === "string" && value.trim().length > 0) {
        return value.trim();
    }
    if (value !== null && value !== undefined) {
        if (
            typeof (value as { toHexString?: () => string }).toHexString ===
            "function"
        ) {
            const hex = (value as { toHexString: () => string }).toHexString();
            if (hex.trim().length > 0) {
                return hex.trim();
            }
        }
        if (typeof (value as { toString?: () => string }).toString === "function") {
            const str = (value as { toString: () => string }).toString();
            if (str.trim().length > 0 && str !== "[object Object]") {
                return str.trim();
            }
        }
    }
    throw new AppError(
        `Failed to serialize required identifier '${fieldName}'`,
        500
    );
};

export const formatCoverageAudit = (audit: ICoverageAudit) => ({
    id: formatRequiredId(audit._id, "audit.id"),
    ownerId: formatRequiredId(audit.ownerId, "audit.ownerId"),
    workspaceId: formatRequiredId(audit.workspaceId, "audit.workspaceId"),
    syllabusId: formatRequiredId(audit.syllabusId, "audit.syllabusId"),
    syllabusRevision: audit.syllabusRevision,
    syllabusTitle: audit.syllabusTitle,
    documentScope: audit.documentScope,
    documentSnapshots: (audit.documentSnapshots ?? []).map((snap) => ({
        documentId: formatRequiredId(
            snap.documentId,
            "documentSnapshot.documentId"
        ),
        originalName: snap.originalName,
        documentUpdatedAt: snap.documentUpdatedAt,
        pageCount: snap.pageCount,
        embeddingModel: snap.embeddingModel ?? null,
    })),
    inputHash: audit.inputHash,
    status: audit.status,
    isStale: Boolean(audit.isStale),
    staleReason: audit.staleReason ?? null,
    errorMessage: audit.errorMessage ?? null,
    jobId: audit.jobId ? audit.jobId.toString() : null,
    progress: audit.progress,
    summary: audit.summary,
    aiMetadata: audit.aiMetadata,
    startedAt: audit.startedAt ?? null,
    completedAt: audit.completedAt ?? null,
    cancelledAt: audit.cancelledAt ?? null,
    createdAt: audit.createdAt,
    updatedAt: audit.updatedAt,
});

export const formatCoverageResult = (result: ICoverageResult) => ({
    id: formatRequiredId(result._id, "coverageResult.id"),
    auditId: formatRequiredId(result.auditId, "coverageResult.auditId"),
    syllabusId: formatRequiredId(
        result.syllabusId,
        "coverageResult.syllabusId"
    ),
    unitId: result.unitId,
    unitTitle: result.unitTitle,
    topicId: result.topicId,
    topicTitle: result.topicTitle,
    subtopicTitles: result.subtopicTitles ?? [],
    order: result.order,
    effectiveStatus: result.effectiveStatus,
    aiAssessment: result.aiAssessment,
    userOverride: result.userOverride,
    evidence: (result.evidence ?? []).map((item) => ({
        documentId: formatRequiredId(item.documentId, "evidence.documentId"),
        documentName: item.documentName,
        chunkId: formatRequiredId(item.chunkId, "evidence.chunkId"),
        pageNumber: item.pageNumber,
        snippet: item.snippet,
        similarityScore: item.similarityScore ?? null,
        retrievalSource: item.retrievalSource,
    })),
    createdAt: result.createdAt,
    updatedAt: result.updatedAt,
});

export const verifyCoverageAuditOwnership = async (
    auditId: string,
    ownerId: string
): Promise<ICoverageAudit> => {
    if (!mongoose.isValidObjectId(auditId)) {
        throw new AppError("Invalid coverage audit ID", 400);
    }

    const audit = await CoverageAudit.findById(auditId);
    if (!audit) {
        throw new AppError("Coverage audit not found", 404);
    }

    if (audit.ownerId.toString() !== ownerId) {
        throw new AppError(
            "You do not have permission to access this coverage audit",
            403
        );
    }

    return audit;
};

const buildSummaryFromStatuses = (
    items: Array<{
        effectiveStatus: TopicCoverageStatus;
        isOverridden: boolean;
    }>,
    totalTopicsFallback?: number
) => {
    let coveredCount = 0;
    let partialCount = 0;
    let missingCount = 0;
    let notCheckedCount = 0;
    let overriddenCount = 0;

    for (const item of items) {
        if (item.isOverridden) {
            overriddenCount += 1;
        }
        if (item.effectiveStatus === "covered") {
            coveredCount += 1;
        } else if (item.effectiveStatus === "partial") {
            partialCount += 1;
        } else if (item.effectiveStatus === "missing") {
            missingCount += 1;
        } else {
            notCheckedCount += 1;
        }
    }

    const totalTopics = totalTopicsFallback ?? items.length;
    const coveragePercentage =
        totalTopics > 0
            ? Math.round(
                  ((coveredCount + partialCount * 0.5) / totalTopics) * 100
              )
            : 0;

    return {
        totalTopics,
        coveredCount,
        partialCount,
        missingCount,
        notCheckedCount,
        overriddenCount,
        coveragePercentage,
    };
};

export const recomputeAuditSummary = async (
    auditId: string,
    ownerId: string
) => {
    const results = await CoverageResult.find({ auditId, ownerId }).select(
        "effectiveStatus userOverride.isOverridden"
    );

    const summary = buildSummaryFromStatuses(
        results.map((r) => ({
            effectiveStatus: r.effectiveStatus,
            isOverridden: Boolean(r.userOverride?.isOverridden),
        }))
    );

    await CoverageAudit.findOneAndUpdate(
        { _id: auditId, ownerId },
        { $set: { summary } }
    );

    return summary;
};

// Escape user/syllabus search phrases safely before Mongo regex execution
const escapeRegex = (raw: string): string =>
    raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const findKeywordCandidateChunks = async (params: {
    ownerId: string;
    workspaceId: string;
    documentIds: string[];
    docNameMap: Map<string, string>;
    searchTerms: string[];
    limit?: number;
}): Promise<CoverageCandidateChunk[]> => {
    const usableTerms = params.searchTerms
        .map((t) => t.trim())
        .filter((t) => t.length >= 3)
        .slice(0, 5);

    if (usableTerms.length === 0 || params.documentIds.length === 0) {
        return [];
    }

    const regexClauses = usableTerms.map((term) => ({
        text: { $regex: escapeRegex(term), $options: "i" },
    }));

    const chunks = await DocumentChunk.find({
        ownerId: new mongoose.Types.ObjectId(params.ownerId),
        workspaceId: new mongoose.Types.ObjectId(params.workspaceId),
        documentId: {
            $in: params.documentIds.map((id) => new mongoose.Types.ObjectId(id)),
        },
        $or: regexClauses,
    })
        .select("_id documentId pageNumber chunkIndex text")
        .limit(params.limit ?? 4);

    return chunks.map((chunk) => ({
        chunkId: chunk._id.toString(),
        documentId: chunk.documentId.toString(),
        documentName:
            params.docNameMap.get(chunk.documentId.toString()) ??
            "Study document",
        pageNumber: chunk.pageNumber,
        chunkIndex: chunk.chunkIndex,
        text: chunk.text,
        similarityScore: null,
        retrievalSource: "keyword",
    }));
};

export interface CreateCoverageAuditResult {
    audit: ReturnType<typeof formatCoverageAudit>;
    warnings: string[];
}

export const createCoverageAudit = async (
    workspaceId: string,
    ownerId: string,
    input: CreateCoverageAuditInput
): Promise<CreateCoverageAuditResult> => {
    await verifyWorkspaceOwnership(workspaceId, ownerId);

    const syllabus = await verifySyllabusOwnership(input.syllabusId, ownerId);
    if (syllabus.workspaceId.toString() !== workspaceId) {
        throw new AppError(
            "Syllabus does not belong to the specified workspace",
            400
        );
    }

    if (syllabus.status !== "confirmed") {
        throw new AppError(
            "Syllabus must be confirmed before running a coverage audit",
            400
        );
    }

    const topics = flattenSyllabusTopics(syllabus.units ?? []);
    if (topics.length === 0) {
        throw new AppError(
            "Confirmed syllabus has no topics to audit",
            400
        );
    }

    const maxTopics = parseBoundedIntEnv(
        process.env.COVERAGE_AUDIT_MAX_TOPICS,
        DEFAULT_MAX_TOPICS_PER_AUDIT,
        1,
        300
    );
    if (topics.length > maxTopics) {
        throw new AppError(
            `Syllabus has ${topics.length} topics, exceeding the audit cap of ${maxTopics} topics per run`,
            400
        );
    }

    const warnings: string[] = [];
    let documentScope: CoverageDocumentScope;
    let eligibleDocs;

    if (input.documentIds && input.documentIds.length > 0) {
        documentScope = "selected";
        const uniqueIds = Array.from(new Set(input.documentIds));
        const verifiedDocs = [];

        for (const docId of uniqueIds) {
            const doc = await verifyDocumentOwnership(docId, ownerId);
            if (doc.workspaceId.toString() !== workspaceId) {
                throw new AppError(
                    "All selected study documents must belong to the target workspace",
                    400
                );
            }
            if (doc.status !== "completed") {
                throw new AppError(
                    `Document '${doc.originalName}' has status '${doc.status}'. Only completed study documents can be audited.`,
                    400
                );
            }
            verifiedDocs.push(doc);
        }
        eligibleDocs = verifiedDocs;
    } else {
        documentScope = "all_completed";
        const workspaceDocs = await DocumentModel.find({
            workspaceId,
            ownerId,
        }).select(
            "_id originalName status updatedAt pageCount embeddingModel"
        );

        eligibleDocs = workspaceDocs.filter((d) => d.status === "completed");
        const skippedDocs = workspaceDocs.filter(
            (d) => d.status !== "completed"
        );

        if (skippedDocs.length > 0) {
            warnings.push(
                `${skippedDocs.length} study document(s) in this workspace are not in 'completed' state and were excluded from this audit.`
            );
        }

        if (eligibleDocs.length === 0) {
            throw new AppError(
                "No completed study documents found in this workspace to audit",
                400
            );
        }
    }

    const documentSnapshots: IDocumentSnapshot[] = eligibleDocs.map((doc) => ({
        documentId: doc._id as mongoose.Types.ObjectId,
        originalName: doc.originalName,
        documentUpdatedAt: doc.updatedAt,
        pageCount: doc.pageCount ?? 0,
        embeddingModel: doc.embeddingModel ?? null,
    }));

    const inputHash = computeCoverageAuditInputHash({
        syllabusId: syllabus._id.toString(),
        syllabusRevision: syllabus.revision ?? 1,
        syllabusInputHash: syllabus.inputHash,
        documentSnapshots: documentSnapshots.map((snap) => ({
            documentId: snap.documentId.toString(),
            documentUpdatedAt: snap.documentUpdatedAt,
        })),
    });

    const activeDuplicate = await CoverageAudit.findOne({
        ownerId,
        workspaceId,
        inputHash,
        status: { $in: ["queued", "processing"] },
    }).select("_id status");

    if (activeDuplicate) {
        throw new AppError(
            `An identical coverage audit is already ${activeDuplicate.status} (id: ${activeDuplicate._id.toString()})`,
            409
        );
    }

    const audit = await CoverageAudit.create({
        ownerId,
        workspaceId,
        syllabusId: syllabus._id,
        syllabusRevision: syllabus.revision ?? 1,
        syllabusTitle: syllabus.title,
        syllabusInputHash: syllabus.inputHash,
        documentScope,
        documentSnapshots,
        inputHash,
        status: "queued",
        isStale: false,
        staleReason: null,
        progress: {
            processedTopics: 0,
            totalTopics: topics.length,
            percent: 0,
            currentTopicTitle: null,
        },
        summary: {
            totalTopics: topics.length,
            coveredCount: 0,
            partialCount: 0,
            missingCount: 0,
            notCheckedCount: topics.length,
            overriddenCount: 0,
            coveragePercentage: 0,
        },
    });

    return {
        audit: formatCoverageAudit(audit),
        warnings,
    };
};

export interface RunCoverageAuditDeps {
    embeddingService?: EmbeddingService;
    llmProvider?: ILlmProvider;
    searchFn?: typeof semanticSearch;
    keywordSearchFn?: typeof findKeywordCandidateChunks;
    isCancelledFn?: () => Promise<boolean>;
    onProgressFn?: (progress: {
        processedTopics: number;
        totalTopics: number;
        percent: number;
        currentTopicTitle: string | null;
    }) => Promise<void>;
    topicDelayMs?: number;
    auditTopK?: number;
}

const buildNotCheckedResultPayload = (
    audit: ICoverageAudit,
    topic: FlattenedSyllabusTopic,
    explanation: string,
    uncertaintyNote: string,
    failureReason: string
) => ({
    auditId: audit._id,
    ownerId: audit.ownerId,
    workspaceId: audit.workspaceId,
    syllabusId: audit.syllabusId,
    unitId: topic.unitId,
    unitTitle: topic.unitTitle,
    topicId: topic.topicId,
    topicTitle: topic.topicTitle,
    subtopicTitles: topic.subtopicTitles,
    order: topic.order,
    effectiveStatus: "not_checked" as TopicCoverageStatus,
    aiAssessment: {
        status: "not_checked" as TopicCoverageStatus,
        confidence: 0,
        explanation,
        uncertaintyNote,
        topSimilarityScore: null,
        matchedTerms: [],
        failureReason,
        evaluatedAt: new Date(),
    },
    userOverride: {
        isOverridden: false,
        status: null,
        reason: null,
        updatedAt: null,
    },
    evidence: [],
});

const verifySupportingEvidence = (
    supportingChunkIds: string[],
    candidateMap: Map<string, CoverageCandidateChunk>
): IVerifiedEvidenceItem[] => {
    const verified: IVerifiedEvidenceItem[] = [];
    const seen = new Set<string>();

    for (const rawId of supportingChunkIds) {
        if (seen.has(rawId)) {
            continue;
        }
        const chunk = candidateMap.get(rawId);
        if (!chunk) {
            continue;
        }
        seen.add(rawId);
        verified.push({
            documentId: new mongoose.Types.ObjectId(chunk.documentId),
            documentName: chunk.documentName,
            chunkId: new mongoose.Types.ObjectId(chunk.chunkId),
            pageNumber: chunk.pageNumber,
            snippet: buildEvidenceSnippet(chunk.text),
            similarityScore: chunk.similarityScore,
            retrievalSource: chunk.retrievalSource,
        });
    }

    return verified;
};

export const runCoverageAudit = async (
    auditId: string,
    ownerId: string,
    deps: RunCoverageAuditDeps = {}
) => {
    const audit = await verifyCoverageAuditOwnership(auditId, ownerId);

    if (audit.status === "cancelled") {
        return formatCoverageAudit(audit);
    }

    const syllabus = await Syllabus.findOne({
        _id: audit.syllabusId,
        ownerId: audit.ownerId,
    });

    if (!syllabus) {
        audit.status = "failed";
        audit.errorMessage = "Target syllabus no longer exists";
        await audit.save();
        throw new AppError("Target syllabus not found", 404);
    }

    const topics = flattenSyllabusTopics(syllabus.units ?? []);
    const scopedDocIds = (audit.documentSnapshots ?? []).map((snap) =>
        snap.documentId.toString()
    );
    const docNameMap = new Map(
        (audit.documentSnapshots ?? []).map((snap) => [
            snap.documentId.toString(),
            snap.originalName,
        ])
    );

    const embedder = deps.embeddingService ?? defaultEmbeddingService;
    const llmConfig = getLlmConfig();
    const llmProvider = deps.llmProvider ?? createLlmProvider(llmConfig);
    const searchFn = deps.searchFn ?? semanticSearch;
    const keywordSearchFn = deps.keywordSearchFn ?? findKeywordCandidateChunks;
    const auditTopK = deps.auditTopK ?? DEFAULT_AUDIT_TOP_K;
    const topicDelayMs =
        deps.topicDelayMs ??
        parseBoundedIntEnv(
            process.env.COVERAGE_AUDIT_TOPIC_DELAY_MS,
            DEFAULT_AUDIT_TOPIC_DELAY_MS,
            0,
            5000
        );

    audit.status = "processing";
    audit.errorMessage = null;
    audit.startedAt = audit.startedAt ?? new Date();
    audit.progress = {
        processedTopics: 0,
        totalTopics: topics.length,
        percent: 0,
        currentTopicTitle: topics[0]?.topicTitle ?? null,
    };
    audit.aiMetadata = {
        embeddingModel: getEmbeddingConfig().model,
        llmModel: llmProvider.modelName,
        promptVersion: COVERAGE_AUDIT_PROMPT_VERSION,
    };
    await audit.save();

    // Clear any prior partial rows if this audit is being retried from queued/failed
    await CoverageResult.deleteMany({ auditId: audit._id, ownerId: audit.ownerId });

    const evaluatedStatuses: Array<{
        effectiveStatus: TopicCoverageStatus;
        isOverridden: boolean;
    }> = [];

    try {
        // Verify study documents are still present and ready before running retrieval
        const currentDocs = await DocumentModel.find({
            _id: {
                $in: scopedDocIds.map((id) => new mongoose.Types.ObjectId(id)),
            },
            ownerId: audit.ownerId,
            workspaceId: audit.workspaceId,
        }).select("_id originalName status");

        const readyDocIds = currentDocs
            .filter((d) => d.status === "completed")
            .map((d) => d._id.toString());

        if (readyDocIds.length === 0) {
            throw new AppError(
                "None of the selected study documents remain completed/available for auditing",
                400
            );
        }

        // Batch-generate embeddings for all syllabus topics cleanly upfront
        const batchEmbeddingResult = await embedder.generateBatchEmbeddings(
            topics.map((t) => t.embeddingQuery),
            { taskType: "RETRIEVAL_QUERY" }
        );

        audit.aiMetadata.embeddingModel = batchEmbeddingResult.model;
        await audit.save();

        for (let idx = 0; idx < topics.length; idx++) {
            const topic = topics[idx];

            if (deps.isCancelledFn && (await deps.isCancelledFn())) {
                const remaining = topics.slice(idx);
                if (remaining.length > 0) {
                    await CoverageResult.insertMany(
                        remaining.map((rem) =>
                            buildNotCheckedResultPayload(
                                audit,
                                rem,
                                "Topic was not evaluated because the coverage audit was cancelled.",
                                "Audit cancelled before evaluating this topic.",
                                "Audit cancelled"
                            )
                        )
                    );
                    for (let r = 0; r < remaining.length; r++) {
                        evaluatedStatuses.push({
                            effectiveStatus: "not_checked",
                            isOverridden: false,
                        });
                    }
                }

                audit.status = "cancelled";
                audit.cancelledAt = new Date();
                audit.summary = buildSummaryFromStatuses(
                    evaluatedStatuses,
                    topics.length
                );
                await audit.save();
                return formatCoverageAudit(audit);
            }

            let topicResultPayload;
            const topicVector = batchEmbeddingResult.embeddings[idx];

            try {
                // Step 1: Hybrid candidate retrieval (semantic vector search + safe keyword lookup)
                const [vectorResponse, keywordHits] = await Promise.all([
                    searchFn({
                        workspaceId: audit.workspaceId.toString(),
                        ownerId: audit.ownerId.toString(),
                        query: topic.embeddingQuery,
                        documentIds: readyDocIds,
                        topK: auditTopK,
                        queryVectorOverride: topicVector,
                        skipOwnershipChecks: true,
                    }),
                    keywordSearchFn({
                        ownerId: audit.ownerId.toString(),
                        workspaceId: audit.workspaceId.toString(),
                        documentIds: readyDocIds,
                        docNameMap,
                        searchTerms: topic.searchTerms,
                        limit: 4,
                    }),
                ]);

                const candidateMap = new Map<string, CoverageCandidateChunk>();

                for (const vHit of vectorResponse.results) {
                    candidateMap.set(vHit.chunkId, {
                        chunkId: vHit.chunkId,
                        documentId: vHit.documentId,
                        documentName: vHit.documentName,
                        pageNumber: vHit.pageNumber,
                        chunkIndex: vHit.chunkIndex,
                        text: vHit.text,
                        similarityScore: vHit.score,
                        retrievalSource: "vector",
                    });
                }

                for (const kHit of keywordHits) {
                    const existing = candidateMap.get(kHit.chunkId);
                    if (existing) {
                        existing.retrievalSource = "hybrid";
                    } else {
                        candidateMap.set(kHit.chunkId, kHit);
                    }
                }

                const candidates = Array.from(candidateMap.values()).slice(0, 8);
                const topSimilarityScore =
                    vectorResponse.results.length > 0
                        ? Math.max(...vectorResponse.results.map((r) => r.score))
                        : null;

                if (candidates.length === 0) {
                    topicResultPayload = {
                        auditId: audit._id,
                        ownerId: audit.ownerId,
                        workspaceId: audit.workspaceId,
                        syllabusId: audit.syllabusId,
                        unitId: topic.unitId,
                        unitTitle: topic.unitTitle,
                        topicId: topic.topicId,
                        topicTitle: topic.topicTitle,
                        subtopicTitles: topic.subtopicTitles,
                        order: topic.order,
                        effectiveStatus: "missing" as TopicCoverageStatus,
                        aiAssessment: {
                            status: "missing" as TopicCoverageStatus,
                            confidence: 0.8,
                            explanation:
                                "No matching study material excerpts were found via semantic or keyword retrieval in the audited PDFs.",
                            uncertaintyNote:
                                "Topics expressed with uncommon terminology or inside scanned diagrams without text may still require manual review.",
                            topSimilarityScore,
                            matchedTerms: [],
                            failureReason: null,
                            evaluatedAt: new Date(),
                        },
                        userOverride: {
                            isOverridden: false,
                            status: null,
                            reason: null,
                            updatedAt: null,
                        },
                        evidence: [],
                    };
                } else {
                    const judgment = await callLlmForStructuredJson({
                        llmProvider,
                        systemInstruction:
                            buildCoverageAuditSystemInstruction(),
                        userPrompt: buildCoverageTopicEvaluationPrompt(
                            topic,
                            candidates
                        ),
                        schema: aiTopicCoverageJudgmentSchema,
                        contextLabel: `Coverage evaluation for '${topic.topicTitle}'`,
                        maxOutputTokens: Math.max(
                            llmConfig.maxOutputTokens,
                            1024
                        ),
                        temperature: 0.1,
                    });

                    const verifiedEvidence = verifySupportingEvidence(
                        judgment.data.supportingChunkIds ?? [],
                        candidateMap
                    );

                    let resolvedStatus = judgment.data.status;
                    let uncertaintyNote =
                        judgment.data.uncertaintyNote ?? null;

                    // Prevent covered/partial claims without verifiable DB-backed evidence
                    if (
                        (resolvedStatus === "covered" ||
                            resolvedStatus === "partial") &&
                        verifiedEvidence.length === 0
                    ) {
                        resolvedStatus = "not_checked";
                        uncertaintyNote =
                            "AI assessment lacked verifiable chunk references from stored study documents and was marked not_checked.";
                    }

                    topicResultPayload = {
                        auditId: audit._id,
                        ownerId: audit.ownerId,
                        workspaceId: audit.workspaceId,
                        syllabusId: audit.syllabusId,
                        unitId: topic.unitId,
                        unitTitle: topic.unitTitle,
                        topicId: topic.topicId,
                        topicTitle: topic.topicTitle,
                        subtopicTitles: topic.subtopicTitles,
                        order: topic.order,
                        effectiveStatus: resolvedStatus,
                        aiAssessment: {
                            status: resolvedStatus,
                            confidence: judgment.data.confidence,
                            explanation: judgment.data.explanation,
                            uncertaintyNote,
                            topSimilarityScore,
                            matchedTerms: judgment.data.matchedTerms ?? [],
                            failureReason: null,
                            evaluatedAt: new Date(),
                        },
                        userOverride: {
                            isOverridden: false,
                            status: null,
                            reason: null,
                            updatedAt: null,
                        },
                        evidence: verifiedEvidence,
                    };
                }
            } catch (topicErr) {
                // Critical rule: failed search/API call NEVER marks a topic as 'missing'
                const errMsg =
                    topicErr instanceof Error
                        ? topicErr.message
                        : "Topic evaluation failed unexpectedly";
                logger.warn(
                    { auditId, topicId: topic.topicId, err: topicErr },
                    "Topic evaluation encountered an error; marking as not_checked"
                );
                topicResultPayload = buildNotCheckedResultPayload(
                    audit,
                    topic,
                    "Unable to verify this topic due to a retrieval or AI evaluation error.",
                    "Error occurred during verification; retry or inspect manually before assuming missing coverage.",
                    errMsg
                );
            }

            await CoverageResult.create(topicResultPayload);
            evaluatedStatuses.push({
                effectiveStatus: topicResultPayload.effectiveStatus,
                isOverridden: false,
            });

            const processedTopics = idx + 1;
            const percent = Math.round((processedTopics / topics.length) * 100);
            const nextProgress = {
                processedTopics,
                totalTopics: topics.length,
                percent,
                currentTopicTitle:
                    idx + 1 < topics.length ? topics[idx + 1].topicTitle : null,
            };

            audit.progress = nextProgress;
            audit.summary = buildSummaryFromStatuses(
                evaluatedStatuses,
                topics.length
            );
            await audit.save();

            if (deps.onProgressFn) {
                await deps.onProgressFn(nextProgress);
            }

            if (idx + 1 < topics.length && topicDelayMs > 0) {
                await sleep(topicDelayMs);
            }
        }

        audit.status = "completed";
        audit.completedAt = new Date();
        audit.progress = {
            processedTopics: topics.length,
            totalTopics: topics.length,
            percent: 100,
            currentTopicTitle: null,
        };
        audit.summary = buildSummaryFromStatuses(
            evaluatedStatuses,
            topics.length
        );
        await audit.save();

        return formatCoverageAudit(audit);
    } catch (error) {
        audit.status = "failed";
        audit.errorMessage =
            error instanceof Error ? error.message : "Coverage audit failed";

        try {
            await audit.save();
        } catch (saveErr) {
            logger.error(
                { err: saveErr, auditId },
                "Failed to persist coverage audit failure status"
            );
        }

        throw error;
    }
};

export const listWorkspaceCoverageAudits = async (
    workspaceId: string,
    ownerId: string,
    query: CoverageAuditListQueryInput
) => {
    await verifyWorkspaceOwnership(workspaceId, ownerId);

    const { page, limit, syllabusId, status } = query;
    const skip = (page - 1) * limit;
    const filter: Record<string, unknown> = { workspaceId, ownerId };
    if (syllabusId) {
        filter.syllabusId = syllabusId;
    }
    if (status) {
        filter.status = status;
    }

    const [audits, total] = await Promise.all([
        CoverageAudit.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit),
        CoverageAudit.countDocuments(filter),
    ]);

    return {
        audits: audits.map(formatCoverageAudit),
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    };
};

export const getCoverageAuditById = async (auditId: string, ownerId: string) => {
    const audit = await verifyCoverageAuditOwnership(auditId, ownerId);
    return formatCoverageAudit(audit);
};

export const getCoverageAuditProgress = async (
    auditId: string,
    ownerId: string
) => {
    const audit = await verifyCoverageAuditOwnership(auditId, ownerId);
    return {
        id: formatRequiredId(audit._id, "audit.id"),
        status: audit.status as CoverageAuditStatus,
        isStale: Boolean(audit.isStale),
        staleReason: audit.staleReason ?? null,
        errorMessage: audit.errorMessage ?? null,
        jobId: audit.jobId ? audit.jobId.toString() : null,
        progress: audit.progress,
        summary: audit.summary,
        startedAt: audit.startedAt ?? null,
        completedAt: audit.completedAt ?? null,
        cancelledAt: audit.cancelledAt ?? null,
    };
};

export const listCoverageAuditResults = async (
    auditId: string,
    ownerId: string,
    query: CoverageResultsQueryInput
) => {
    const audit = await verifyCoverageAuditOwnership(auditId, ownerId);

    const { page, limit, status, unitId, overriddenOnly } = query;
    const skip = (page - 1) * limit;
    const filter: Record<string, unknown> = { auditId, ownerId };

    if (status) {
        filter.effectiveStatus = status;
    }
    if (unitId) {
        filter.unitId = unitId;
    }
    if (overriddenOnly) {
        filter["userOverride.isOverridden"] = true;
    }

    const [results, total] = await Promise.all([
        CoverageResult.find(filter)
            .sort({ order: 1 })
            .skip(skip)
            .limit(limit),
        CoverageResult.countDocuments(filter),
    ]);

    return {
        audit: formatCoverageAudit(audit),
        results: results.map(formatCoverageResult),
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    };
};

export const overrideCoverageResult = async (
    auditId: string,
    topicId: string,
    ownerId: string,
    input: OverrideCoverageResultInput
) => {
    const audit = await verifyCoverageAuditOwnership(auditId, ownerId);

    if (audit.status === "queued" || audit.status === "processing") {
        throw new AppError(
            "Cannot override results while the coverage audit is still running",
            409
        );
    }

    const result = await CoverageResult.findOne({
        auditId,
        topicId,
        ownerId,
    });

    if (!result) {
        throw new AppError(
            "Coverage result for the specified topic was not found",
            404
        );
    }

    if (input.status === null) {
        result.userOverride = {
            isOverridden: false,
            status: null,
            reason: null,
            updatedAt: new Date(),
        };
        result.effectiveStatus = result.aiAssessment.status;
    } else {
        result.userOverride = {
            isOverridden: true,
            status: input.status,
            reason: input.reason?.trim() || null,
            updatedAt: new Date(),
        };
        result.effectiveStatus = input.status;
    }

    await result.save();
    const summary = await recomputeAuditSummary(auditId, ownerId);

    return {
        result: formatCoverageResult(result),
        summary,
    };
};

export const deleteCoverageAudit = async (
    auditId: string,
    ownerId: string
): Promise<void> => {
    const audit = await verifyCoverageAuditOwnership(auditId, ownerId);

    if (audit.status === "processing") {
        throw new AppError(
            "Cancel the running coverage audit before deleting it",
            409
        );
    }

    await CoverageResult.deleteMany({ auditId, ownerId });
    await CoverageAudit.findOneAndDelete({ _id: auditId, ownerId });
};
