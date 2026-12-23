import mongoose from "mongoose";
import { z } from "zod";

export const workspaceChatSchema = z
    .object({
        question: z
            .string()
            .trim()
            .min(1, "Question is required")
            .max(2000, "Question cannot exceed 2000 characters"),

        conversationId: z
            .string()
            .trim()
            .refine((value) => mongoose.isValidObjectId(value), {
                message: "Invalid conversation ID",
            })
            .optional(),

        documentId: z
            .string()
            .trim()
            .refine((value) => mongoose.isValidObjectId(value), {
                message: "Invalid document ID",
            })
            .optional(),

        topK: z.coerce
            .number()
            .int("topK must be an integer")
            .min(1, "topK must be at least 1")
            .max(10, "topK cannot exceed 10")
            .optional()
            .default(5),
    })
    .strict();

export type WorkspaceChatBody = z.infer<typeof workspaceChatSchema>;

export const conversationListQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(50).optional().default(10),
    workspaceId: z
        .string()
        .trim()
        .refine((value) => mongoose.isValidObjectId(value), {
            message: "Invalid workspace ID",
        })
        .optional(),
});

export const conversationDetailQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});
