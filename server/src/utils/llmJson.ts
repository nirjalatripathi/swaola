import { z } from "zod";
import {
    ILlmProvider,
    LlmProviderError,
} from "../services/llm/llmProvider.interface.js";
import AppError from "./AppError.js";

const stripJsonCodeFence = (rawText: string): string => {
    const trimmed = rawText.trim();
    const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    if (fenceMatch) {
        return fenceMatch[1].trim();
    }
    return trimmed;
};

export const parseAndValidateLlmJson = <T>(
    rawText: string,
    schema: z.ZodType<T>,
    contextLabel: string
): T => {
    const cleaned = stripJsonCodeFence(rawText);

    let parsed: unknown;
    try {
        parsed = JSON.parse(cleaned);
    } catch {
        throw new AppError(
            `${contextLabel} returned invalid JSON format from AI model`,
            502
        );
    }

    const validated = schema.safeParse(parsed);
    if (!validated.success) {
        const firstIssue = validated.error.issues[0];
        const detail = firstIssue
            ? `${firstIssue.path.join(".") || "root"}: ${firstIssue.message}`
            : "schema validation failed";
        throw new AppError(
            `${contextLabel} AI output failed validation (${detail})`,
            502
        );
    }

    return validated.data;
};

export interface CallStructuredJsonOptions<T> {
    llmProvider: ILlmProvider;
    systemInstruction: string;
    userPrompt: string;
    schema: z.ZodType<T>;
    contextLabel: string;
    maxOutputTokens?: number;
    temperature?: number;
    maxRetries?: number;
    baseDelayMs?: number;
}

const sleep = (ms: number): Promise<void> =>
    ms <= 0
        ? Promise.resolve()
        : new Promise((resolve) => setTimeout(resolve, ms));

export const callLlmForStructuredJson = async <T>(
    options: CallStructuredJsonOptions<T>
): Promise<{
    data: T;
    model: string;
    finishReason?: string;
    usage?: { promptTokens?: number; outputTokens?: number; totalTokens?: number };
}> => {
    const maxRetries = options.maxRetries ?? 2;
    const baseDelayMs = options.baseDelayMs ?? 400;
    let attempt = 0;

    while (true) {
        try {
            const response = await options.llmProvider.generateAnswer({
                systemInstruction: options.systemInstruction,
                messages: [{ role: "user", content: options.userPrompt }],
                maxOutputTokens: options.maxOutputTokens ?? 4096,
                temperature: options.temperature ?? 0.1,
                responseMimeType: "application/json",
            });

            if (response.finishReason === "MAX_TOKENS") {
                throw new AppError(
                    `${options.contextLabel} AI output was truncated at the token limit`,
                    502
                );
            }

            const data = parseAndValidateLlmJson(
                response.text,
                options.schema,
                options.contextLabel
            );

            return {
                data,
                model: response.model,
                finishReason: response.finishReason,
                usage: response.usage,
            };
        } catch (error) {
            if (
                error instanceof LlmProviderError &&
                error.retryable &&
                attempt < maxRetries
            ) {
                const delay = baseDelayMs * Math.pow(2, attempt);
                attempt += 1;
                await sleep(delay);
                continue;
            }

            if (error instanceof AppError) {
                throw error;
            }

            if (error instanceof LlmProviderError) {
                if (error.statusCode === 429) {
                    throw new AppError(
                        "AI rate limit exceeded. Please wait and try again.",
                        429
                    );
                }
                if (error.statusCode === 401 || error.statusCode === 403) {
                    throw new AppError(
                        "AI service authentication failed. Check provider configuration.",
                        502
                    );
                }
                throw new AppError(
                    `${options.contextLabel} AI service failed: ${error.message}`,
                    502
                );
            }

            throw new AppError(`${options.contextLabel} failed unexpectedly`, 502);
        }
    }
};
