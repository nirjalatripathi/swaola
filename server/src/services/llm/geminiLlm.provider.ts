import {
    GenerateAnswerInput,
    GenerateAnswerResult,
    ILlmProvider,
    LlmProviderError,
} from "./llmProvider.interface.js";

export interface GeminiLlmProviderOptions {
    apiKey: string;
    model: string;
    maxOutputTokens?: number;
    timeoutMs?: number;
    temperature?: number;
    baseUrl?: string;
    fetchImpl?: typeof fetch;
}

interface GeminiContentPart {
    text?: string;
    thought?: boolean;
}

interface GeminiGenerateContentResponse {
    candidates?: Array<{
        content?: {
            parts?: GeminiContentPart[];
        };
        finishReason?: string;
    }>;
    promptFeedback?: {
        blockReason?: string;
    };
    usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
    };
    error?: {
        message?: string;
        status?: string;
        code?: number;
    };
}

const DEFAULT_GEMINI_BASE_URL =
    "https://generativelanguage.googleapis.com/v1beta";

export class GeminiLlmProvider implements ILlmProvider {
    public readonly providerName = "gemini";
    public readonly modelName: string;

    private readonly apiKey: string;
    private readonly maxOutputTokens: number;
    private readonly timeoutMs: number;
    private readonly temperature?: number;
    private readonly baseUrl: string;
    private readonly fetchImpl: typeof fetch;

    constructor(options: GeminiLlmProviderOptions) {
        if (!options.apiKey || !options.apiKey.trim()) {
            throw new LlmProviderError("Gemini API key is missing", {
                provider: "gemini",
                statusCode: 500,
                retryable: false,
            });
        }

        this.apiKey = options.apiKey.trim();
        this.modelName = options.model.replace(/^models\//, "");
        this.maxOutputTokens = options.maxOutputTokens ?? 1024;
        this.timeoutMs = options.timeoutMs ?? 30000;
        this.temperature = options.temperature;
        this.baseUrl = (options.baseUrl || DEFAULT_GEMINI_BASE_URL).replace(
            /\/$/,
            ""
        );
        this.fetchImpl = options.fetchImpl ?? fetch;
    }

    async generateAnswer(
        input: GenerateAnswerInput
    ): Promise<GenerateAnswerResult> {
        const generationConfig: Record<string, unknown> = {
            maxOutputTokens: input.maxOutputTokens ?? this.maxOutputTokens,
        };

        const effectiveTemperature = input.temperature ?? this.temperature;
        if (effectiveTemperature !== undefined) {
            generationConfig.temperature = effectiveTemperature;
        }

        if (input.responseMimeType) {
            generationConfig.responseMimeType = input.responseMimeType;
        }

        if (input.responseSchema) {
            generationConfig.responseSchema = input.responseSchema;
        }

        const payload = {
            systemInstruction: {
                parts: [{ text: input.systemInstruction }],
            },
            contents: input.messages.map((msg) => ({
                role: msg.role === "assistant" ? "model" : "user",
                parts: [{ text: msg.content }],
            })),
            generationConfig,
        };

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);

        try {
            const response = await this.fetchImpl(
                `${this.baseUrl}/models/${this.modelName}:generateContent`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "x-goog-api-key": this.apiKey,
                    },
                    body: JSON.stringify(payload),
                    signal: controller.signal,
                }
            );

            let data: GeminiGenerateContentResponse;
            try {
                data = (await response.json()) as GeminiGenerateContentResponse;
            } catch (parseError) {
                throw new LlmProviderError(
                    `Gemini API returned an invalid JSON response (HTTP ${response.status})`,
                    {
                        provider: "gemini",
                        statusCode: response.status,
                        retryable:
                            response.status >= 500 || response.status === 429,
                        cause: parseError,
                    }
                );
            }

            if (!response.ok) {
                const detail = data?.error?.message || response.statusText;
                const retryable =
                    response.status === 429 || response.status >= 500;
                throw new LlmProviderError(
                    `Gemini generation API error (${response.status}): ${detail}`,
                    {
                        provider: "gemini",
                        statusCode: response.status,
                        retryable,
                        code: data?.error?.status,
                    }
                );
            }

            if (data.promptFeedback?.blockReason) {
                throw new LlmProviderError(
                    `Prompt was blocked by safety filters (${data.promptFeedback.blockReason})`,
                    {
                        provider: "gemini",
                        statusCode: 400,
                        retryable: false,
                        code: data.promptFeedback.blockReason,
                    }
                );
            }

            const candidate = data.candidates?.[0];
            if (!candidate) {
                throw new LlmProviderError(
                    "Gemini response did not include any answer candidate",
                    { provider: "gemini", retryable: false }
                );
            }

            if (candidate.finishReason === "SAFETY") {
                throw new LlmProviderError(
                    "Response was blocked by safety filters",
                    {
                        provider: "gemini",
                        statusCode: 400,
                        retryable: false,
                        code: "SAFETY",
                    }
                );
            }

            const textParts = (candidate.content?.parts ?? [])
                .filter(
                    (part) =>
                        part.thought !== true && typeof part.text === "string"
                )
                .map((part) => part.text!.trim())
                .filter((part) => part.length > 0);

            const answerText = textParts.join("\n").trim();

            if (!answerText) {
                throw new LlmProviderError(
                    "Gemini response contained empty answer text",
                    { provider: "gemini", retryable: false }
                );
            }

            return {
                text: answerText,
                model: this.modelName,
                finishReason: candidate.finishReason,
                usage: data.usageMetadata
                    ? {
                          promptTokens: data.usageMetadata.promptTokenCount,
                          outputTokens: data.usageMetadata.candidatesTokenCount,
                          totalTokens: data.usageMetadata.totalTokenCount,
                      }
                    : undefined,
            };
        } catch (error) {
            if (error instanceof LlmProviderError) {
                throw error;
            }

            const isAbort =
                error instanceof Error && error.name === "AbortError";
            throw new LlmProviderError(
                isAbort
                    ? `Gemini generation request timed out after ${this.timeoutMs}ms`
                    : "Network error while calling Gemini generation API",
                {
                    provider: "gemini",
                    retryable: true,
                    cause: error,
                }
            );
        } finally {
            clearTimeout(timer);
        }
    }
}
