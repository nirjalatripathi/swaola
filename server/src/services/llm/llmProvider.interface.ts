export interface LlmChatTurn {
    role: "user" | "assistant";
    content: string;
}

export interface GenerateAnswerInput {
    systemInstruction: string;
    messages: LlmChatTurn[];
    maxOutputTokens?: number;
    temperature?: number;
    responseMimeType?: "text/plain" | "application/json";
    responseSchema?: Record<string, unknown>;
}

export interface LlmTokenUsage {
    promptTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
}

export interface GenerateAnswerResult {
    text: string;
    model: string;
    finishReason?: string;
    usage?: LlmTokenUsage;
}

export interface LlmProviderErrorOptions {
    provider: string;
    statusCode?: number;
    retryable?: boolean;
    code?: string;
    cause?: unknown;
}

// Provider-specific error kept separate from HTTP/application AppError
export class LlmProviderError extends Error {
    public readonly provider: string;
    public readonly statusCode?: number;
    public readonly retryable: boolean;
    public readonly code?: string;

    constructor(message: string, options: LlmProviderErrorOptions) {
        super(message);
        this.name = "LlmProviderError";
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

export interface ILlmProvider {
    readonly providerName: string;
    readonly modelName: string;
    generateAnswer(input: GenerateAnswerInput): Promise<GenerateAnswerResult>;
}
