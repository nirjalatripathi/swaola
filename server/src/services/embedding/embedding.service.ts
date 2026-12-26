import {
    DEFAULT_EMBEDDING_BATCH_SIZE,
    getEmbeddingConfig,
} from "../../config/embedding.config.js";
import AppError from "../../utils/AppError.js";
import { createEmbeddingProvider } from "./embeddingProvider.factory.js";
import {
    EmbeddingProviderError,
    GenerateEmbeddingOptions,
    IEmbeddingProvider,
} from "./embeddingProvider.interface.js";

export interface EmbeddingServiceOptions {
    provider?: IEmbeddingProvider;
    batchSize?: number;
    maxRetries?: number;
    baseDelayMs?: number;
}

export interface EmbeddableChunkInput {
    text: string;
    embedding?: number[];
    embeddingModel?: string | null;
    embeddingDimensions?: number | null;
}

export interface EmbeddedChunkResult {
    embedding: number[];
    embeddingModel: string;
    embeddingDimensions: number;
    regenerated: boolean;
}

const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_BASE_DELAY_MS = 300;

const sleep = (ms: number): Promise<void> =>
    ms <= 0
        ? Promise.resolve()
        : new Promise((resolve) => setTimeout(resolve, ms));

const hasValidEmbedding = (
    vector: unknown,
    expectedDimensions: number
): vector is number[] => {
    if (!Array.isArray(vector) || vector.length !== expectedDimensions) {
        return false;
    }

    return vector.every(
        (value) => typeof value === "number" && Number.isFinite(value)
    );
};

const translateProviderError = (error: unknown): AppError => {
    if (error instanceof AppError) {
        return error;
    }

    if (error instanceof EmbeddingProviderError) {
        if (error.statusCode === 429) {
            return new AppError(
                "Embedding service rate limit exceeded. Please try again later.",
                429
            );
        }

        if (error.statusCode === 401 || error.statusCode === 403) {
            return new AppError(
                "Embedding service authentication failed. Check provider configuration.",
                502
            );
        }

        return new AppError(
            `Embedding generation failed: ${error.message}`,
            502
        );
    }

    return new AppError("Embedding generation failed unexpectedly", 502);
};

export class EmbeddingService {
    private readonly providerOverride?: IEmbeddingProvider;
    private readonly batchSizeOverride?: number;
    private readonly maxRetries: number;
    private readonly baseDelayMs: number;

    constructor(options: EmbeddingServiceOptions = {}) {
        this.providerOverride = options.provider;
        this.batchSizeOverride = options.batchSize;
        this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
        this.baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
    }

    private resolveProvider(): {
        provider: IEmbeddingProvider;
        batchSize: number;
    } {
        if (this.providerOverride) {
            return {
                provider: this.providerOverride,
                batchSize: this.batchSizeOverride ?? DEFAULT_EMBEDDING_BATCH_SIZE,
            };
        }

        const config = getEmbeddingConfig();
        return {
            provider: createEmbeddingProvider(config),
            batchSize: this.batchSizeOverride ?? config.batchSize,
        };
    }

    private validateText(text: string): string {
        if (typeof text !== "string" || text.trim().length === 0) {
            throw new AppError("Text for embedding cannot be empty", 400);
        }
        return text.trim();
    }

    private validateDimensions(
        vector: unknown,
        expectedDimensions: number
    ): number[] {
        if (!hasValidEmbedding(vector, expectedDimensions)) {
            const received = Array.isArray(vector) ? vector.length : 0;
            throw new AppError(
                `Embedding dimension mismatch: expected ${expectedDimensions}, received ${received}`,
                502
            );
        }
        return vector;
    }

    private async withRetry<T>(operation: () => Promise<T>): Promise<T> {
        let attempt = 0;

        while (true) {
            try {
                return await operation();
            } catch (error) {
                if (
                    error instanceof EmbeddingProviderError &&
                    error.retryable &&
                    attempt < this.maxRetries
                ) {
                    const delay = this.baseDelayMs * Math.pow(2, attempt);
                    attempt += 1;
                    await sleep(delay);
                    continue;
                }

                throw translateProviderError(error);
            }
        }
    }

    async generateEmbedding(
        text: string,
        options: GenerateEmbeddingOptions = {}
    ): Promise<{
        embedding: number[];
        model: string;
        dimensions: number;
    }> {
        const cleanText = this.validateText(text);
        const { provider } = this.resolveProvider();

        const vector = await this.withRetry(() =>
            provider.embedText(cleanText, options)
        );
        this.validateDimensions(vector, provider.dimensions);

        return {
            embedding: vector,
            model: provider.modelName,
            dimensions: provider.dimensions,
        };
    }

    async generateBatchEmbeddings(
        texts: string[],
        options: GenerateEmbeddingOptions = {}
    ): Promise<{
        embeddings: number[][];
        model: string;
        dimensions: number;
    }> {
        if (texts.length === 0) {
            const { provider } = this.resolveProvider();
            return {
                embeddings: [],
                model: provider.modelName,
                dimensions: provider.dimensions,
            };
        }

        const cleanTexts = texts.map((text) => this.validateText(text));
        const { provider, batchSize } = this.resolveProvider();
        const allEmbeddings: number[][] = [];

        for (let i = 0; i < cleanTexts.length; i += batchSize) {
            const batch = cleanTexts.slice(i, i + batchSize);
            const batchVectors = await this.withRetry(() =>
                provider.embedBatch(batch, options)
            );

            if (batchVectors.length !== batch.length) {
                throw new AppError(
                    `Embedding batch count mismatch: expected ${batch.length}, received ${batchVectors.length}`,
                    502
                );
            }

            for (const vector of batchVectors) {
                this.validateDimensions(vector, provider.dimensions);
                allEmbeddings.push(vector);
            }
        }

        return {
            embeddings: allEmbeddings,
            model: provider.modelName,
            dimensions: provider.dimensions,
        };
    }

    // Generate embeddings only for chunks missing a matching vector for the current model/dimensions
    async embedMissingChunks(
        chunks: EmbeddableChunkInput[],
        options: GenerateEmbeddingOptions = {}
    ): Promise<EmbeddedChunkResult[]> {
        if (chunks.length === 0) {
            return [];
        }

        const { provider } = this.resolveProvider();
        const pendingIndexes: number[] = [];
        const pendingTexts: string[] = [];

        chunks.forEach((chunk, index) => {
            const alreadyCurrent =
                hasValidEmbedding(chunk.embedding, provider.dimensions) &&
                chunk.embeddingModel === provider.modelName &&
                chunk.embeddingDimensions === provider.dimensions;

            if (!alreadyCurrent) {
                pendingIndexes.push(index);
                pendingTexts.push(this.validateText(chunk.text));
            }
        });

        const generatedMap = new Map<number, number[]>();
        if (pendingTexts.length > 0) {
            const { embeddings } = await this.generateBatchEmbeddings(
                pendingTexts,
                {
                    taskType: "RETRIEVAL_DOCUMENT",
                    ...options,
                }
            );

            pendingIndexes.forEach((chunkIdx, pos) => {
                generatedMap.set(chunkIdx, embeddings[pos]);
            });
        }

        return chunks.map((chunk, index) => {
            const generated = generatedMap.get(index);
            if (generated) {
                return {
                    embedding: generated,
                    embeddingModel: provider.modelName,
                    embeddingDimensions: provider.dimensions,
                    regenerated: true,
                };
            }

            return {
                embedding: chunk.embedding as number[],
                embeddingModel: provider.modelName,
                embeddingDimensions: provider.dimensions,
                regenerated: false,
            };
        });
    }
}

export const embeddingService = new EmbeddingService();
