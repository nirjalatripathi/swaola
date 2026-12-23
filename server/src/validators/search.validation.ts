import mongoose from "mongoose";
import { z } from "zod";

export const semanticSearchSchema = z.object({
    query: z
        .string()
        .trim()
        .min(1, "Search query is required")
        .max(1000, "Search query cannot exceed 1000 characters"),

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
        .max(20, "topK cannot exceed 20")
        .optional()
        .default(5),
});

export type SemanticSearchBody = z.infer<typeof semanticSearchSchema>;
