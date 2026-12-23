import AppError from "../utils/AppError.js";

export type LlmProviderType = "gemini";

export interface LlmConfig {
    provider: LlmProviderType;
    model: string;
    geminiApiKey: string;
    maxOutputTokens: number;
    timeoutMs: number;
    temperature?: number;
    minSimilarityScore: number;
    historyLimit: number;
}

const SUPPORTED_LLM_PROVIDERS = new Set<string>(["gemini"]);
export const DEFAULT_LLM_PROVIDER: LlmProviderType = "gemini";
// Verified active Gemini Flash model (gemini-2.5-flash and gemini-3.5-flash are deprecated)
export const DEFAULT_LLM_MODEL = "gemini-3.8-flash";
export const DEFAULT_LLM_MAX_OUTPUT_TOKENS = 1024;
export const DEFAULT_LLM_TIMEOUT_MS = 30000;
/**
 * MongoDB Atlas cosine vectorSearchScore maps raw cosine [-1, 1] via (1 + cosine) / 2 -> [0, 1].
 * 0.50 represents orthogonal/unrelated vectors; 0.55 filters clearly unrelated chunks while
 * remaining permissive enough for cross-lingual English/Nepali retrieval.
 */
export const DEFAULT_RAG_MIN_SIMILARITY_SCORE = 0.55;
export const DEFAULT_RAG_HISTORY_LIMIT = 6;

const parseIntInRange = (
    raw: string | undefined,
    fallback: number,
    name: string,
    min: number,
    max: number
): number => {
    if (raw === undefined || raw.trim() === "") {
        return fallback;
    }

    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
        throw new AppError(
            `Invalid ${name} configuration: must be an integer between ${min} and ${max}`,
            500
        );
    }

    return parsed;
};

const parseFloatInRange = (
    raw: string | undefined,
    fallback: number,
    name: string,
    min: number,
    max: number
): number => {
    if (raw === undefined || raw.trim() === "") {
        return fallback;
    }

    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
        throw new AppError(
            `Invalid ${name} configuration: must be a number between ${min} and ${max}`,
            500
        );
    }

    return parsed;
};

export const getLlmConfig = (): LlmConfig => {
    const rawProvider = (process.env.LLM_PROVIDER || DEFAULT_LLM_PROVIDER)
        .trim()
        .toLowerCase();

    if (!SUPPORTED_LLM_PROVIDERS.has(rawProvider)) {
        throw new AppError(
            `Unsupported LLM_PROVIDER '${rawProvider}'. Supported providers: gemini`,
            500
        );
    }

    const model = (process.env.LLM_MODEL || DEFAULT_LLM_MODEL).trim();
    if (!model) {
        throw new AppError("LLM_MODEL cannot be empty", 500);
    }

    const maxOutputTokens = parseIntInRange(
        process.env.LLM_MAX_OUTPUT_TOKENS,
        DEFAULT_LLM_MAX_OUTPUT_TOKENS,
        "LLM_MAX_OUTPUT_TOKENS",
        64,
        8192
    );

    const timeoutMs = parseIntInRange(
        process.env.LLM_TIMEOUT_MS,
        DEFAULT_LLM_TIMEOUT_MS,
        "LLM_TIMEOUT_MS",
        1000,
        120000
    );

    const minSimilarityScore = parseFloatInRange(
        process.env.RAG_MIN_SIMILARITY_SCORE,
        DEFAULT_RAG_MIN_SIMILARITY_SCORE,
        "RAG_MIN_SIMILARITY_SCORE",
        0,
        1
    );

    const historyLimit = parseIntInRange(
        process.env.RAG_HISTORY_LIMIT,
        DEFAULT_RAG_HISTORY_LIMIT,
        "RAG_HISTORY_LIMIT",
        0,
        20
    );

    const rawTemp = process.env.LLM_TEMPERATURE;
    const temperature =
        rawTemp !== undefined && rawTemp.trim() !== ""
            ? parseFloatInRange(rawTemp, 0.2, "LLM_TEMPERATURE", 0, 2)
            : undefined;

    return {
        provider: rawProvider as LlmProviderType,
        model,
        geminiApiKey: (process.env.GEMINI_API_KEY || "").trim(),
        maxOutputTokens,
        timeoutMs,
        temperature,
        minSimilarityScore,
        historyLimit,
    };
};

export const requireLlmGeminiApiKey = (config: LlmConfig): string => {
    if (!config.geminiApiKey) {
        throw new AppError(
            "GEMINI_API_KEY is missing from environment variables",
            500
        );
    }
    return config.geminiApiKey;
};
