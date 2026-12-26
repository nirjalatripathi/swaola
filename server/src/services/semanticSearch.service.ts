import mongoose from "mongoose";
import { getEmbeddingConfig } from "../config/embedding.config.js";
import DocumentChunk from "../models/DocumentChunk.js";
import AppError from "../utils/AppError.js";
import { verifyDocumentOwnership } from "./document.service.js";
import {
    EmbeddingService,
    embeddingService as defaultEmbeddingService,
} from "./embedding/embedding.service.js";
import { verifyWorkspaceOwnership } from "./workspace.service.js";

export interface SemanticSearchInput {
    workspaceId: string;
    ownerId: string;
    query: string;
    documentId?: string;
    documentIds?: string[];
    topK?: number;
    queryVectorOverride?: number[];
    skipOwnershipChecks?: boolean;
}

export interface SemanticSearchResultItem {
    chunkId: string;
    documentId: string;
    documentName: string;
    workspaceId: string;
    pageNumber: number;
    chunkIndex: number;
    text: string;
    score: number;
}

export interface SemanticSearchResponse {
    query: string;
    topK: number;
    model: string;
    dimensions: number;
    total: number;
    results: SemanticSearchResultItem[];
}

export interface SemanticSearchServiceOptions {
    embeddingService?: EmbeddingService;
    vectorIndexName?: string;
}

interface RawVectorSearchHit {
    _id: mongoose.Types.ObjectId | string;
    documentId: mongoose.Types.ObjectId | string;
    documentName?: string | null;
    workspaceId: mongoose.Types.ObjectId | string;
    pageNumber: number;
    chunkIndex: number;
    text: string;
    score: number;
}

const DEFAULT_TOP_K = 5;
const MAX_TOP_K = 20;

const isVectorIndexUnavailableError = (error: unknown): boolean => {
    if (!error || typeof error !== "object") {
        return false;
    }

    const err = error as {
        code?: number;
        codeName?: string;
        message?: string;
    };
    const msg = (err.message || "").toLowerCase();

    return (
        err.codeName === "IndexNotFound" ||
        err.codeName === "InvalidPipelineOperator" ||
        err.code === 40324 ||
        err.code === 31082 ||
        msg.includes("$vectorsearch") ||
        msg.includes("vector search") ||
        msg.includes("index not found") ||
        msg.includes("atlas search")
    );
};

export const semanticSearch = async (
    input: SemanticSearchInput,
    options: SemanticSearchServiceOptions = {}
): Promise<SemanticSearchResponse> => {
    const cleanQuery =
        typeof input.query === "string" ? input.query.trim() : "";

    if (!cleanQuery) {
        throw new AppError("Search query cannot be empty", 400);
    }

    const topK = Math.min(
        Math.max(input.topK ?? DEFAULT_TOP_K, 1),
        MAX_TOP_K
    );

    // Enforce workspace and optional document ownership before running any retrieval
    if (!input.skipOwnershipChecks) {
        await verifyWorkspaceOwnership(input.workspaceId, input.ownerId);
    }

    const requestedDocIds = [
        ...(input.documentId ? [input.documentId] : []),
        ...(input.documentIds ?? []),
    ];
    const uniqueDocIds = Array.from(new Set(requestedDocIds));

    if (!input.skipOwnershipChecks && uniqueDocIds.length > 0) {
        for (const docId of uniqueDocIds) {
            const doc = await verifyDocumentOwnership(docId, input.ownerId);
            if (doc.workspaceId.toString() !== input.workspaceId) {
                throw new AppError(
                    "Document does not belong to the specified workspace",
                    400
                );
            }
        }
    }

    const embedder = options.embeddingService ?? defaultEmbeddingService;
    const embeddingConfig = getEmbeddingConfig();
    const vectorIndexName =
        options.vectorIndexName ?? embeddingConfig.atlasVectorIndexName;

    let queryVector: number[];
    let model: string;
    let dimensions: number;

    if (
        Array.isArray(input.queryVectorOverride) &&
        input.queryVectorOverride.length > 0
    ) {
        queryVector = input.queryVectorOverride;
        model = embeddingConfig.model;
        dimensions = queryVector.length;
    } else {
        const generated = await embedder.generateEmbedding(cleanQuery, {
            taskType: "RETRIEVAL_QUERY",
        });
        queryVector = generated.embedding;
        model = generated.model;
        dimensions = generated.dimensions;
    }

    const ownerObjectId = new mongoose.Types.ObjectId(input.ownerId);
    const workspaceObjectId = new mongoose.Types.ObjectId(input.workspaceId);

    const vectorFilter: Record<string, unknown> = {
        ownerId: ownerObjectId,
        workspaceId: workspaceObjectId,
    };

    if (uniqueDocIds.length === 1) {
        vectorFilter.documentId = new mongoose.Types.ObjectId(uniqueDocIds[0]);
    } else if (uniqueDocIds.length > 1) {
        vectorFilter.documentId = {
            $in: uniqueDocIds.map((id) => new mongoose.Types.ObjectId(id)),
        };
    }

    const numCandidates = Math.max(topK * 10, 50);

    const pipeline: mongoose.PipelineStage[] = [
        {
            $vectorSearch: {
                index: vectorIndexName,
                path: "embedding",
                queryVector,
                numCandidates,
                limit: topK,
                filter: vectorFilter,
            },
        } as unknown as mongoose.PipelineStage,
        {
            $addFields: {
                score: { $meta: "vectorSearchScore" },
            },
        },
        {
            $match: vectorFilter,
        },
        {
            $lookup: {
                from: "documents",
                localField: "documentId",
                foreignField: "_id",
                as: "document",
            },
        },
        {
            $unwind: {
                path: "$document",
                preserveNullAndEmptyArrays: true,
            },
        },
        {
            $project: {
                _id: 1,
                documentId: 1,
                workspaceId: 1,
                chunkIndex: 1,
                pageNumber: 1,
                text: 1,
                score: 1,
                documentName: "$document.originalName",
            },
        },
    ];

    let hits: RawVectorSearchHit[];

    try {
        hits = await DocumentChunk.aggregate<RawVectorSearchHit>(pipeline);
    } catch (error) {
        if (isVectorIndexUnavailableError(error)) {
            throw new AppError(
                `MongoDB Atlas Vector Search index '${vectorIndexName}' is not configured or unavailable. Create the vector index on collection 'documentchunks' before running semantic search.`,
                503
            );
        }
        throw error;
    }

    const results: SemanticSearchResultItem[] = hits.map((hit) => ({
        chunkId: hit._id.toString(),
        documentId: hit.documentId.toString(),
        documentName: hit.documentName || "Unknown document",
        workspaceId: hit.workspaceId.toString(),
        pageNumber: hit.pageNumber,
        chunkIndex: hit.chunkIndex,
        text: hit.text,
        score: hit.score,
    }));

    return {
        query: cleanQuery,
        topK,
        model,
        dimensions,
        total: results.length,
        results,
    };
};
