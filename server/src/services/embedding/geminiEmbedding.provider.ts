import {
    EmbeddingProviderError,
    GenerateEmbeddingOptions,
    IEmbeddingProvider,
} from "./embeddingProvider.interface.js";

export interface GeminiEmbeddingProviderOptions {
    apiKey: string;
    model: string;
    dimensions: number;
    timeoutMs?: number;
    baseUrl?: string;
    fetchImpl?: typeof fetch;
}

interface GeminiEmbedResponse {
    embedding?: {
        values?: unknown;
    };
    error?: {
        message?: string;
        status?: string;
        code?: number;
    };
}

interface GeminiBatchEmbedResponse {
    embeddings?: Array<{
        values?: unknown;
    }>;
    error?: {
        message?: string;
        status?: string;
        code?: number;
    };
}

const DEFAULT_GEMINI_BASE_URL =
    "https://generativelanguage.googleapis.com/v1beta";

export class GeminiEmbeddingProvider implements IEmbeddingProvider {
    public readonly providerName = "gemini";
    public readonly modelName: string;
    public readonly dimensions: number;

    private readonly apiKey: string;
    private readonly timeoutMs: number;
    private readonly baseUrl: string;
    private readonly fetchImpl: typeof fetch;

    constructor(options: GeminiEmbeddingProviderOptions) {
        if (!options.apiKey || !options.apiKey.trim()) {
            throw new EmbeddingProviderError(
                "Gemini API key is missing",
                { provider: "gemini", statusCode: 500, retryable: false }
            );
        }

        this.apiKey = options.apiKey.trim();
        this.modelName = options.model.replace(/^models\//, "");
        this.dimensions = options.dimensions;
        this.timeoutMs = options.timeoutMs ?? 15000;
        this.baseUrl = (options.baseUrl || DEFAULT_GEMINI_BASE_URL).replace(
            /\/$/,
            ""
        );
        this.fetchImpl = options.fetchImpl ?? fetch;
    }

    private buildRequestBody(
        text: string,
        options?: GenerateEmbeddingOptions
    ): Record<string, unknown> {
        const body: Record<string, unknown> = {
            model: `models/${this.modelName}`,
            content: {
                parts: [{ text }],
            },
            outputDimensionality: this.dimensions,
        };

        if (options?.taskType) {
            body.taskType = options.taskType;
        }

        if (options?.title && options.taskType === "RETRIEVAL_DOCUMENT") {
            body.title = options.title;
        }

        return body;
    }

    private validateVector(values: unknown): number[] {
        if (!Array.isArray(values)) {
            throw new EmbeddingProviderError(
                "Gemini response did not contain a valid embedding array",
                { provider: "gemini", retryable: false }
            );
        }

        for (const num of values) {
            if (typeof num !== "number" || !Number.isFinite(num)) {
                throw new EmbeddingProviderError(
                    "Gemini response contained non-numeric embedding values",
                    { provider: "gemini", retryable: false }
                );
            }
        }

        return values as number[];
    }

    private async postJson<T>(endpoint: string, payload: unknown): Promise<T> {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);

        try {
            const response = await this.fetchImpl(`${this.baseUrl}${endpoint}`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": this.apiKey,
                },
                body: JSON.stringify(payload),
                signal: controller.signal,
            });

            let data: T & {
                error?: { message?: string; status?: string; code?: number };
            };

            try {
                data = (await response.json()) as typeof data;
            } catch (parseError) {
                throw new EmbeddingProviderError(
                    `Gemini API returned an invalid JSON response (HTTP ${response.status})`,
                    {
                        provider: "gemini",
                        statusCode: response.status,
                        retryable: response.status >= 500 || response.status === 429,
                        cause: parseError,
                    }
                );
            }

            if (!response.ok) {
                const detail = data?.error?.message || response.statusText;
                const retryable =
                    response.status === 429 || response.status >= 500;
                throw new EmbeddingProviderError(
                    `Gemini embedding API error (${response.status}): ${detail}`,
                    {
                        provider: "gemini",
                        statusCode: response.status,
                        retryable,
                        code: data?.error?.status,
                    }
                );
            }

            return data;
        } catch (error) {
            if (error instanceof EmbeddingProviderError) {
                throw error;
            }

            const isAbort =
                error instanceof Error && error.name === "AbortError";
            throw new EmbeddingProviderError(
                isAbort
                    ? `Gemini embedding request timed out after ${this.timeoutMs}ms`
                    : "Network error while calling Gemini embedding API",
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

    async embedText(
        text: string,
        options?: GenerateEmbeddingOptions
    ): Promise<number[]> {
        const data = await this.postJson<GeminiEmbedResponse>(
            `/models/${this.modelName}:embedContent`,
            this.buildRequestBody(text, options)
        );

        return this.validateVector(data.embedding?.values);
    }

    async embedBatch(
        texts: string[],
        options?: GenerateEmbeddingOptions
    ): Promise<number[][]> {
        if (texts.length === 0) {
            return [];
        }

        const data = await this.postJson<GeminiBatchEmbedResponse>(
            `/models/${this.modelName}:batchEmbedContents`,
            {
                requests: texts.map((text) =>
                    this.buildRequestBody(text, options)
                ),
            }
        );

        if (
            !Array.isArray(data.embeddings) ||
            data.embeddings.length !== texts.length
        ) {
            throw new EmbeddingProviderError(
                `Gemini batch embedding count mismatch: expected ${texts.length}, received ${Array.isArray(data.embeddings) ? data.embeddings.length : 0}`,
                { provider: "gemini", retryable: false }
            );
        }

        return data.embeddings.map((entry) =>
            this.validateVector(entry.values)
        );
    }
}
