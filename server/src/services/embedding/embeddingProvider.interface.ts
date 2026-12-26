export type EmbeddingTaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

export interface GenerateEmbeddingOptions {
    taskType?: EmbeddingTaskType;
    title?: string;
}

export interface EmbeddingProviderErrorOptions {
    provider: string;
    statusCode?: number;
    retryable?: boolean;
    code?: string;
    cause?: unknown;
}

// Provider-level error kept separate from HTTP/application AppError
export class EmbeddingProviderError extends Error {
    public readonly provider: string;
    public readonly statusCode?: number;
    public readonly retryable: boolean;
    public readonly code?: string;

    constructor(message: string, options: EmbeddingProviderErrorOptions) {
        super(message);
        this.name = "EmbeddingProviderError";
        this.provider = options.provider;
        this.statusCode = options.statusCode;
        this.retryable = options.retryable ?? false;
        this.code = options.code;
        if (options.cause !== undefined) {
            (this as Error & { cause?: unknown }).cause = options.cause;
        }
        Object.setPrototypeOf(this, new.target.prototype);
    }
}

export interface IEmbeddingProvider {
    readonly providerName: string;
    readonly modelName: string;
    readonly dimensions: number;
    embedText(
        text: string,
        options?: GenerateEmbeddingOptions
    ): Promise<number[]>;
    embedBatch(
        texts: string[],
        options?: GenerateEmbeddingOptions
    ): Promise<number[][]>;
}
