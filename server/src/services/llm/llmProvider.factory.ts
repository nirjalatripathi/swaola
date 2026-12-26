import {
    getLlmConfig,
    LlmConfig,
    requireLlmGeminiApiKey,
} from "../../config/llm.config.js";
import { GeminiLlmProvider } from "./geminiLlm.provider.js";
import { ILlmProvider } from "./llmProvider.interface.js";

export const createLlmProvider = (
    config: LlmConfig = getLlmConfig(),
    fetchImpl?: typeof fetch
): ILlmProvider => {
    switch (config.provider) {
        case "gemini": {
            const apiKey = requireLlmGeminiApiKey(config);
            return new GeminiLlmProvider({
                apiKey,
                model: config.model,
                maxOutputTokens: config.maxOutputTokens,
                timeoutMs: config.timeoutMs,
                temperature: config.temperature,
                fetchImpl,
            });
        }
    }
};
