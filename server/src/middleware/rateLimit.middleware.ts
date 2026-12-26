import { Request, Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";

const parsePositiveIntEnv = (
    raw: string | undefined,
    fallback: number
): number => {
    if (!raw || !raw.trim()) {
        return fallback;
    }
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

export interface AiRateLimiterOptions {
    windowMs?: number;
    maxRequests?: number;
    message?: string;
}

export const createAiRateLimiter = (options: AiRateLimiterOptions = {}) => {
    const windowMs =
        options.windowMs ??
        parsePositiveIntEnv(process.env.AI_RATE_LIMIT_WINDOW_MS, 60000);

    return rateLimit({
        windowMs,
        limit: () =>
            options.maxRequests ??
            parsePositiveIntEnv(process.env.AI_RATE_LIMIT_MAX_REQUESTS, 20),
        standardHeaders: "draft-8",
        legacyHeaders: false,
        keyGenerator: (req: Request, res: Response) => {
            if (typeof res.locals.userId === "string" && res.locals.userId) {
                return `user:${res.locals.userId}`;
            }
            return `ip:${ipKeyGenerator(req.ip || "127.0.0.1")}`;
        },
        handler: (_req: Request, res: Response) => {
            res.status(429).json({
                success: false,
                message:
                    options.message ??
                    "Too many AI requests. Please wait a moment before trying again.",
            });
        },
    });
};

export const aiEndpointRateLimiter = createAiRateLimiter();
