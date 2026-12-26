import pino from "pino";

const resolveLogLevel = (): string => {
    const configured = process.env.LOG_LEVEL?.trim();
    if (configured) {
        return configured;
    }

    // Keep test runner output clean unless LOG_LEVEL is explicitly set
    if (
        process.env.NODE_ENV === "test" ||
        process.argv.some((arg) => arg.includes("--test"))
    ) {
        return "silent";
    }

    return "info";
};

export const logger = pino({
    name: "swaola-api",
    level: resolveLogLevel(),
    redact: {
        paths: [
            "req.headers.authorization",
            "authorization",
            "password",
            "passwordHash",
            "token",
            "geminiApiKey",
            "*.geminiApiKey",
            "*.apiKey",
            "*.text",
            "*.rawText",
            "*.prompt",
            "*.content",
        ],
        censor: "[REDACTED]",
    },
});

export const createChildLogger = (bindings: Record<string, unknown>) =>
    logger.child(bindings);
