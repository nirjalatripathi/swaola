import AppError from "../utils/AppError.js";

export type EmbeddingProviderType = "gemini";

export interface EmbeddingConfig {
    provider: EmbeddingProviderType;
    model: string;
    dimensions: number;
    geminiApiKey: string;
    atlasVectorIndexName: string;
    batchSize: number;
    timeoutMs: number;
}

const SUPPORTED_PROVIDERS = new Set<string>(["gemini"]);
export const DEFAULT_EMBEDDING_PROVIDER: EmbeddingProviderType = "gemini";
export const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001";
export const DEFAULT_EMBEDDING_DIMENSIONS = 768;
export const DEFAULT_ATLAS_VECTOR_INDEX_NAME = "document_chunks_vector_index";
export const DEFAULT_EMBEDDING_BATCH_SIZE = 50;
export const DEFAULT_EMBEDDING_TIMEOUT_MS = 15000;

const parsePositiveInt = (
    raw: string | undefined,
    fallback: number,
    name: string,
    max?: number
): number => {
    if (raw === undefined || raw.trim() === "") {
        return fallback;
    }

    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed <= 0 || (max && parsed > max)) {
        throw new AppError(
            `Invalid ${name} configuration: must be a positive integer${max ? ` <= ${max}` : ""}`,
            500
        );
    }

    return parsed;
};

export const getEmbeddingConfig = (): EmbeddingConfig => {
    const rawProvider = (
        process.env.EMBEDDING_PROVIDER || DEFAULT_EMBEDDING_PROVIDER
    )
        .trim()
        .toLowerCase();

    if (!SUPPORTED_PROVIDERS.has(rawProvider)) {
        throw new AppError(
            `Unsupported EMBEDDING_PROVIDER '${rawProvider}'. Supported providers: gemini`,
            500
        );
    }

    const model = (process.env.EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL).trim();
    if (!model) {
        throw new AppError("EMBEDDING_MODEL cannot be empty", 500);
    }

    const dimensions = parsePositiveInt(
        process.env.EMBEDDING_DIMENSIONS,
        DEFAULT_EMBEDDING_DIMENSIONS,
        "EMBEDDING_DIMENSIONS",
        3072
    );

    const batchSize = parsePositiveInt(
        process.env.EMBEDDING_BATCH_SIZE,
        DEFAULT_EMBEDDING_BATCH_SIZE,
        "EMBEDDING_BATCH_SIZE",
        100
    );

    const timeoutMs = parsePositiveInt(
        process.env.EMBEDDING_TIMEOUT_MS,
        DEFAULT_EMBEDDING_TIMEOUT_MS,
        "EMBEDDING_TIMEOUT_MS"
    );

    const atlasVectorIndexName = (
        process.env.ATLAS_VECTOR_INDEX_NAME || DEFAULT_ATLAS_VECTOR_INDEX_NAME
    ).trim();

    if (!atlasVectorIndexName) {
        throw new AppError("ATLAS_VECTOR_INDEX_NAME cannot be empty", 500);
    }

    return {
        provider: rawProvider as EmbeddingProviderType,
        model,
        dimensions,
        geminiApiKey: (process.env.GEMINI_API_KEY || "").trim(),
        atlasVectorIndexName,
        batchSize,
        timeoutMs,
    };
};

export const requireGeminiApiKey = (config: EmbeddingConfig): string => {
    if (!config.geminiApiKey) {
        throw new AppError(
            "GEMINI_API_KEY is missing from environment variables",
            500
        );
    }
    return config.geminiApiKey;
};
