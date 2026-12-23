import {
    EmbeddingConfig,
    getEmbeddingConfig,
    requireGeminiApiKey,
} from "../../config/embedding.config.js";
import { IEmbeddingProvider } from "./embeddingProvider.interface.js";
import { GeminiEmbeddingProvider } from "./geminiEmbedding.provider.js";

export const createEmbeddingProvider = (
    config: EmbeddingConfig = getEmbeddingConfig(),
    fetchImpl?: typeof fetch
): IEmbeddingProvider => {
    switch (config.provider) {
        case "gemini": {
            const apiKey = requireGeminiApiKey(config);
            return new GeminiEmbeddingProvider({
                apiKey,
                model: config.model,
                dimensions: config.dimensions,
                timeoutMs: config.timeoutMs,
                fetchImpl,
            });
        }
    }
};
