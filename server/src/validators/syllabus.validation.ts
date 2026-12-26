import mongoose from "mongoose";
import { z } from "zod";

export const MAX_SYLLABUS_TEXT_CHARS = 60000;

export const createSyllabusTextSchema = z
    .object({
        title: z
            .string()
            .trim()
            .min(2, "Syllabus title must be at least 2 characters")
            .max(160, "Syllabus title cannot exceed 160 characters")
            .optional(),
        rawText: z
            .string()
            .trim()
            .min(20, "Syllabus text must contain at least 20 characters")
            .max(
                MAX_SYLLABUS_TEXT_CHARS,
                `Syllabus text cannot exceed ${MAX_SYLLABUS_TEXT_CHARS} characters`
            ),
    })
    .strict();

export const createSyllabusMultipartFieldsSchema = z
    .object({
        title: z
            .string()
            .trim()
            .min(2, "Syllabus title must be at least 2 characters")
            .max(160, "Syllabus title cannot exceed 160 characters")
            .optional(),
        rawText: z
            .string()
            .trim()
            .min(20, "Syllabus text must contain at least 20 characters")
            .max(MAX_SYLLABUS_TEXT_CHARS)
            .optional(),
    })
    .strict();

export const syllabusListQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(50).optional().default(10),
    status: z
        .enum(["draft", "processing", "confirmed", "failed"])
        .optional(),
});

export type SyllabusListQueryInput = z.infer<typeof syllabusListQuerySchema>;

const keywordArraySchema = z
    .array(z.string().trim().min(1).max(120))
    .max(20)
    .optional()
    .default([]);

const subtopicInputSchema = z
    .object({
        subtopicId: z.string().trim().min(1).max(80).optional(),
        title: z.string().trim().min(1, "Subtopic title is required").max(240),
        description: z.string().trim().max(1000).nullable().optional(),
        keywords: keywordArraySchema,
        sourcePageNumber: z.number().int().min(1).nullable().optional(),
        origin: z
            .enum(["extracted", "ai_suggested", "user_added"])
            .optional(),
        order: z.number().int().min(0).optional(),
    })
    .strict();

const topicInputSchema = z
    .object({
        topicId: z.string().trim().min(1).max(80).optional(),
        title: z.string().trim().min(1, "Topic title is required").max(240),
        description: z.string().trim().max(1500).nullable().optional(),
        keywords: keywordArraySchema,
        aiSuggestedKeywords: keywordArraySchema,
        learningOutcomes: z
            .array(z.string().trim().min(1).max(400))
            .max(15)
            .optional()
            .default([]),
        sourcePageNumber: z.number().int().min(1).nullable().optional(),
        origin: z
            .enum(["extracted", "ai_suggested", "user_added"])
            .optional(),
        order: z.number().int().min(0).optional(),
        subtopics: z.array(subtopicInputSchema).max(50).optional().default([]),
    })
    .strict();

const unitInputSchema = z
    .object({
        unitId: z.string().trim().min(1).max(80).optional(),
        unitNumber: z.string().trim().max(40).nullable().optional(),
        title: z.string().trim().min(1, "Unit title is required").max(240),
        description: z.string().trim().max(1500).nullable().optional(),
        sourcePageStart: z.number().int().min(1).nullable().optional(),
        sourcePageEnd: z.number().int().min(1).nullable().optional(),
        origin: z
            .enum(["extracted", "ai_suggested", "user_added"])
            .optional(),
        order: z.number().int().min(0).optional(),
        topics: z
            .array(topicInputSchema)
            .min(1, "Each unit must contain at least one topic")
            .max(100),
    })
    .strict();

export const updateSyllabusSchema = z
    .object({
        title: z
            .string()
            .trim()
            .min(2, "Syllabus title must be at least 2 characters")
            .max(160, "Syllabus title cannot exceed 160 characters")
            .optional(),
        units: z
            .array(unitInputSchema)
            .min(1, "Syllabus must contain at least one unit")
            .max(50)
            .optional(),
    })
    .strict()
    .refine(
        (val) => val.title !== undefined || val.units !== undefined,
        "At least title or units must be provided"
    );

export type UpdateSyllabusInput = z.infer<typeof updateSyllabusSchema>;

// Schema enforced on Gemini structured JSON syllabus extraction output
export const aiExtractedSyllabusSchema = z.object({
    suggestedTitle: z.string().trim().min(1).max(160).nullable().optional(),
    warnings: z.array(z.string().trim().max(300)).max(20).optional().default([]),
    units: z
        .array(
            z.object({
                unitNumber: z.string().trim().max(40).nullable().optional(),
                title: z.string().trim().min(1).max(240),
                description: z.string().trim().max(1500).nullable().optional(),
                sourcePageStart: z.number().int().min(1).nullable().optional(),
                sourcePageEnd: z.number().int().min(1).nullable().optional(),
                topics: z
                    .array(
                        z.object({
                            title: z.string().trim().min(1).max(240),
                            description: z
                                .string()
                                .trim()
                                .max(1500)
                                .nullable()
                                .optional(),
                            keywords: z
                                .array(z.string().trim().min(1).max(120))
                                .max(15)
                                .optional()
                                .default([]),
                            aiSuggestedKeywords: z
                                .array(z.string().trim().min(1).max(120))
                                .max(10)
                                .optional()
                                .default([]),
                            learningOutcomes: z
                                .array(z.string().trim().min(1).max(400))
                                .max(15)
                                .optional()
                                .default([]),
                            sourcePageNumber: z
                                .number()
                                .int()
                                .min(1)
                                .nullable()
                                .optional(),
                            subtopics: z
                                .array(
                                    z.object({
                                        title: z.string().trim().min(1).max(240),
                                        description: z
                                            .string()
                                            .trim()
                                            .max(1000)
                                            .nullable()
                                            .optional(),
                                        keywords: z
                                            .array(
                                                z.string().trim().min(1).max(120)
                                            )
                                            .max(10)
                                            .optional()
                                            .default([]),
                                        sourcePageNumber: z
                                            .number()
                                            .int()
                                            .min(1)
                                            .nullable()
                                            .optional(),
                                    })
                                )
                                .max(30)
                                .optional()
                                .default([]),
                        })
                    )
                    .min(1)
                    .max(60),
            })
        )
        .min(1)
        .max(40),
});

export type AiExtractedSyllabus = z.infer<typeof aiExtractedSyllabusSchema>;

export const isValidObjectIdString = (value: string): boolean =>
    mongoose.isValidObjectId(value);
