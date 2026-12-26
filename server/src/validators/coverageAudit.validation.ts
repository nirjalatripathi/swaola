import mongoose from "mongoose";
import { z } from "zod";

export const createCoverageAuditSchema = z
    .object({
        syllabusId: z
            .string()
            .trim()
            .refine((value) => mongoose.isValidObjectId(value), {
                message: "Invalid syllabus ID",
            }),
        documentIds: z
            .array(
                z
                    .string()
                    .trim()
                    .refine((value) => mongoose.isValidObjectId(value), {
                        message: "Invalid document ID",
                    })
            )
            .min(1, "Select at least one study document or omit documentIds")
            .max(50, "Cannot audit more than 50 study documents at once")
            .optional(),
    })
    .strict();

export type CreateCoverageAuditInput = z.infer<
    typeof createCoverageAuditSchema
>;

export const coverageAuditListQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(50).optional().default(10),
    syllabusId: z
        .string()
        .trim()
        .refine((value) => mongoose.isValidObjectId(value), {
            message: "Invalid syllabus ID",
        })
        .optional(),
    status: z
        .enum(["queued", "processing", "completed", "failed", "cancelled"])
        .optional(),
});

export type CoverageAuditListQueryInput = z.infer<
    typeof coverageAuditListQuerySchema
>;

export const coverageResultsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(50),
    status: z
        .enum(["covered", "partial", "missing", "not_checked"])
        .optional(),
    unitId: z.string().trim().min(1).max(80).optional(),
    overriddenOnly: z
        .enum(["true", "false"])
        .optional()
        .transform((val) => val === "true"),
});

export type CoverageResultsQueryInput = z.infer<
    typeof coverageResultsQuerySchema
>;

export const overrideCoverageResultSchema = z
    .object({
        status: z
            .enum(["covered", "partial", "missing", "not_checked"])
            .nullable(),
        reason: z
            .string()
            .trim()
            .max(500, "Override reason cannot exceed 500 characters")
            .optional(),
    })
    .strict();

export type OverrideCoverageResultInput = z.infer<
    typeof overrideCoverageResultSchema
>;

export const aiTopicCoverageJudgmentSchema = z.object({
    status: z.enum(["covered", "partial", "missing", "not_checked"]),
    confidence: z.number().min(0).max(1),
    explanation: z.string().trim().min(1).max(1200),
    uncertaintyNote: z.string().trim().max(500).nullable().optional(),
    matchedTerms: z
        .array(z.string().trim().min(1).max(120))
        .max(15)
        .optional()
        .default([]),
    supportingChunkIds: z
        .array(z.string().trim().min(1).max(80))
        .max(10)
        .optional()
        .default([]),
});

export type AiTopicCoverageJudgment = z.infer<
    typeof aiTopicCoverageJudgmentSchema
>;

export const jobListQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(50).optional().default(20),
    status: z
        .enum(["queued", "running", "completed", "failed", "cancelled"])
        .optional(),
    jobType: z.enum(["syllabus_extraction", "coverage_audit"]).optional(),
});

export type JobListQueryInput = z.infer<typeof jobListQuerySchema>;
