import crypto from "node:crypto";
import mongoose from "mongoose";
import { getLlmConfig } from "../config/llm.config.js";
import BackgroundJob from "../models/BackgroundJob.js";
import CoverageAudit from "../models/CoverageAudit.js";
import CoverageResult from "../models/CoverageResult.js";
import Syllabus, { ISyllabus, ISyllabusUnit } from "../models/Syllabus.js";
import AppError from "../utils/AppError.js";
import { callLlmForStructuredJson } from "../utils/llmJson.js";
import { logger } from "../utils/logger.js";
import {
    sanitizeOriginalFilename,
    validateUploadedPdf,
} from "../utils/pdfValidation.js";
import {
    buildSyllabusExtractionSystemInstruction,
    buildSyllabusExtractionUserPrompt,
    computeSyllabusInputHash,
    formatPagesForSyllabusExtraction,
    normalizeExtractedSyllabus,
    SYLLABUS_EXTRACTION_PROMPT_VERSION,
} from "../utils/syllabusPrompt.js";
import {
    aiExtractedSyllabusSchema,
    SyllabusListQueryInput,
    UpdateSyllabusInput,
} from "../validators/syllabus.validation.js";
import { createLlmProvider } from "./llm/llmProvider.factory.js";
import { ILlmProvider } from "./llm/llmProvider.interface.js";
import { extractTextFromPdfBuffer } from "./pdfExtraction.service.js";
import { IStorageService, storageService } from "./storage.service.js";
import { verifyWorkspaceOwnership } from "./workspace.service.js";

const formatRequiredId = (value: unknown, fieldName: string): string => {
    if (typeof value === "string" && value.trim().length > 0) {
        return value.trim();
    }
    if (value !== null && value !== undefined) {
        if (
            typeof (value as { toHexString?: () => string }).toHexString ===
            "function"
        ) {
            const hex = (value as { toHexString: () => string }).toHexString();
            if (hex.trim().length > 0) {
                return hex.trim();
            }
        }
        if (typeof (value as { toString?: () => string }).toString === "function") {
            const str = (value as { toString: () => string }).toString();
            if (str.trim().length > 0 && str !== "[object Object]") {
                return str.trim();
            }
        }
    }
    throw new AppError(
        `Failed to serialize required identifier '${fieldName}'`,
        500
    );
};

export const countSyllabusTopics = (units: ISyllabusUnit[]): number =>
    units.reduce((sum, unit) => sum + (unit.topics?.length ?? 0), 0);

export const formatSyllabus = (syllabus: ISyllabus, includeUnits = true) => ({
    id: formatRequiredId(syllabus._id, "syllabus.id"),
    ownerId: formatRequiredId(syllabus.ownerId, "syllabus.ownerId"),
    workspaceId: formatRequiredId(syllabus.workspaceId, "syllabus.workspaceId"),
    title: syllabus.title,
    sourceType: syllabus.sourceType,
    originalName: syllabus.originalName ?? null,
    fileSize: syllabus.fileSize ?? null,
    pageCount: syllabus.pageCount ?? 0,
    status: syllabus.status,
    errorMessage: syllabus.errorMessage ?? null,
    revision: syllabus.revision ?? 1,
    confirmedAt: syllabus.confirmedAt ?? null,
    unitCount: syllabus.units?.length ?? 0,
    topicCount: countSyllabusTopics(syllabus.units ?? []),
    extractionMetadata: syllabus.extractionMetadata ?? {
        model: null,
        promptVersion: null,
        extractedAt: null,
        warnings: [],
    },
    ...(includeUnits ? { units: syllabus.units ?? [] } : {}),
    createdAt: syllabus.createdAt,
    updatedAt: syllabus.updatedAt,
});

export const verifySyllabusOwnership = async (
    syllabusId: string,
    ownerId: string
): Promise<ISyllabus> => {
    if (!mongoose.isValidObjectId(syllabusId)) {
        throw new AppError("Invalid syllabus ID", 400);
    }

    const syllabus = await Syllabus.findById(syllabusId);
    if (!syllabus) {
        throw new AppError("Syllabus not found", 404);
    }

    if (syllabus.ownerId.toString() !== ownerId) {
        throw new AppError(
            "You do not have permission to access this syllabus",
            403
        );
    }

    return syllabus;
};

export interface SyllabusServiceDeps {
    storage?: IStorageService;
    llmProvider?: ILlmProvider;
    maxSourceChars?: number;
}

export interface CreateSyllabusInput {
    workspaceId: string;
    ownerId: string;
    file?: Express.Multer.File;
    title?: string;
    rawText?: string;
}

export const createSyllabusInWorkspace = async (
    input: CreateSyllabusInput,
    deps: SyllabusServiceDeps = {}
) => {
    await verifyWorkspaceOwnership(input.workspaceId, input.ownerId);

    const storage = deps.storage ?? storageService;
    let sourceType: "pdf" | "text";
    let originalName: string | null = null;
    let storageKey: string | null = null;
    let mimeType: string | null = null;
    let fileSize: number | null = null;
    let sourceText = "";
    let inputHash = "";
    let resolvedTitle = input.title?.trim() || "";

    if (input.file) {
        const validFile = validateUploadedPdf(input.file);
        sourceType = "pdf";
        originalName = sanitizeOriginalFilename(validFile.originalname);
        mimeType = validFile.mimetype;
        fileSize = validFile.size;
        inputHash = computeSyllabusInputHash("pdf", validFile.buffer);

        if (!resolvedTitle) {
            resolvedTitle = originalName.replace(/\.pdf$/i, "") || "Course Syllabus";
        }
    } else if (typeof input.rawText === "string" && input.rawText.trim().length > 0) {
        sourceType = "text";
        sourceText = input.rawText.trim();
        inputHash = computeSyllabusInputHash("text", sourceText);
        if (!resolvedTitle) {
            resolvedTitle = "Pasted Course Syllabus";
        }
    } else {
        throw new AppError(
            "Provide either a syllabus PDF file or syllabus rawText",
            400
        );
    }

    const existingDuplicate = await Syllabus.findOne({
        workspaceId: input.workspaceId,
        ownerId: input.ownerId,
        inputHash,
    }).select("_id title status");

    if (existingDuplicate) {
        throw new AppError(
            `An identical syllabus ('${existingDuplicate.title}') already exists in this workspace (id: ${existingDuplicate._id.toString()})`,
            409
        );
    }

    if (input.file) {
        const saved = await storage.saveFile({
            buffer: input.file.buffer,
            ownerId: input.ownerId,
            workspaceId: input.workspaceId,
        });
        storageKey = saved.storageKey;
    }

    try {
        const syllabus = await Syllabus.create({
            ownerId: input.ownerId,
            workspaceId: input.workspaceId,
            title: resolvedTitle.slice(0, 160),
            sourceType,
            originalName,
            storageKey,
            mimeType,
            fileSize,
            pageCount: sourceType === "text" ? 1 : 0,
            sourceText,
            inputHash,
            status: "processing",
            errorMessage: null,
            revision: 1,
            confirmedAt: null,
            units: [],
        });

        return formatSyllabus(syllabus);
    } catch (error) {
        if (storageKey) {
            await storage.deleteFile(storageKey);
        }
        throw error;
    }
};

export const extractSyllabusStructure = async (
    syllabusId: string,
    ownerId: string,
    deps: SyllabusServiceDeps = {}
) => {
    const syllabus = await verifySyllabusOwnership(syllabusId, ownerId);
    const storage = deps.storage ?? storageService;
    const llmProvider = deps.llmProvider ?? createLlmProvider(getLlmConfig());

    if (syllabus.status !== "processing") {
        syllabus.status = "processing";
        syllabus.errorMessage = null;
        await syllabus.save();
    }

    try {
        let pageTaggedText = "";
        let pageCount = syllabus.pageCount || 1;
        let warnings: string[] = [];

        if (syllabus.sourceType === "pdf") {
            if (!syllabus.storageKey) {
                throw new AppError("Syllabus PDF storage key is missing", 500);
            }
            const buffer = await storage.readFile(syllabus.storageKey);
            const extracted = await extractTextFromPdfBuffer(buffer);
            pageCount = extracted.pageCount;

            const formatted = formatPagesForSyllabusExtraction(
                extracted.pages,
                deps.maxSourceChars
            );
            pageTaggedText = formatted.text;
            syllabus.sourceText = pageTaggedText;
            syllabus.pageCount = pageCount;

            if (formatted.truncated) {
                warnings.push(
                    "Syllabus text exceeded maximum extraction window and was truncated."
                );
            }
        } else {
            const formatted = formatPagesForSyllabusExtraction(
                [{ pageNumber: 1, text: syllabus.sourceText }],
                deps.maxSourceChars
            );
            pageTaggedText = formatted.text;
            pageCount = 1;
            if (formatted.truncated) {
                warnings.push(
                    "Syllabus text exceeded maximum extraction window and was truncated."
                );
            }
        }

        if (!pageTaggedText.trim()) {
            throw new AppError(
                "Syllabus contains no extractable text to organize",
                422
            );
        }

        const llmResult = await callLlmForStructuredJson({
            llmProvider,
            systemInstruction: buildSyllabusExtractionSystemInstruction(),
            userPrompt: buildSyllabusExtractionUserPrompt(
                pageTaggedText,
                syllabus.title
            ),
            schema: aiExtractedSyllabusSchema,
            contextLabel: "Syllabus extraction",
            maxOutputTokens: Math.max(getLlmConfig().maxOutputTokens, 4096),
            temperature: 0.1,
        });

        const normalized = normalizeExtractedSyllabus(llmResult.data, pageCount);
        warnings = [...warnings, ...normalized.warnings];

        if (normalized.units.length === 0) {
            throw new AppError(
                "No valid syllabus units or topics could be extracted from the source",
                422
            );
        }

        if (
            llmResult.data.suggestedTitle &&
            (syllabus.title === "Pasted Course Syllabus" ||
                syllabus.title === "Course Syllabus")
        ) {
            syllabus.title = llmResult.data.suggestedTitle.slice(0, 160);
        }

        syllabus.units = normalized.units;
        syllabus.status = "draft";
        syllabus.confirmedAt = null;
        syllabus.errorMessage = null;
        syllabus.extractionMetadata = {
            model: llmResult.model,
            promptVersion: SYLLABUS_EXTRACTION_PROMPT_VERSION,
            extractedAt: new Date(),
            warnings,
        };

        await syllabus.save();
        return formatSyllabus(syllabus);
    } catch (error) {
        syllabus.status = "failed";
        syllabus.errorMessage =
            error instanceof Error
                ? error.message
                : "Syllabus extraction failed";

        try {
            await syllabus.save();
        } catch (saveErr) {
            logger.error(
                { err: saveErr, syllabusId },
                "Failed to persist syllabus failure state"
            );
        }

        throw error;
    }
};

export const listWorkspaceSyllabi = async (
    workspaceId: string,
    ownerId: string,
    query: SyllabusListQueryInput
) => {
    await verifyWorkspaceOwnership(workspaceId, ownerId);

    const { page, limit, status } = query;
    const skip = (page - 1) * limit;
    const filter: Record<string, unknown> = { workspaceId, ownerId };
    if (status) {
        filter.status = status;
    }

    const [syllabi, total] = await Promise.all([
        Syllabus.find(filter)
            .select("-sourceText")
            .sort({ updatedAt: -1 })
            .skip(skip)
            .limit(limit),
        Syllabus.countDocuments(filter),
    ]);

    return {
        syllabi: syllabi.map((s) => formatSyllabus(s, false)),
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    };
};

export const getSyllabusById = async (syllabusId: string, ownerId: string) => {
    const syllabus = await verifySyllabusOwnership(syllabusId, ownerId);
    return formatSyllabus(syllabus, true);
};

export const updateSyllabusStructure = async (
    syllabusId: string,
    ownerId: string,
    input: UpdateSyllabusInput
) => {
    const syllabus = await verifySyllabusOwnership(syllabusId, ownerId);

    if (syllabus.status === "processing") {
        throw new AppError(
            "Cannot edit syllabus while extraction is still processing",
            409
        );
    }

    if (input.title !== undefined) {
        syllabus.title = input.title.trim();
    }

    if (input.units !== undefined) {
        // Normalize order indexes and preserve or generate stable identifiers
        const normalizedUnits: ISyllabusUnit[] = input.units.map(
            (unit, uIdx) => ({
                unitId: unit.unitId || crypto.randomUUID(),
                unitNumber: unit.unitNumber ?? null,
                title: unit.title.trim(),
                description: unit.description ?? null,
                sourcePageStart: unit.sourcePageStart ?? null,
                sourcePageEnd: unit.sourcePageEnd ?? null,
                origin: unit.origin ?? "user_added",
                order: uIdx,
                topics: unit.topics.map((topic, tIdx) => ({
                    topicId: topic.topicId || crypto.randomUUID(),
                    title: topic.title.trim(),
                    description: topic.description ?? null,
                    keywords: Array.from(new Set(topic.keywords ?? [])),
                    aiSuggestedKeywords: Array.from(
                        new Set(topic.aiSuggestedKeywords ?? [])
                    ),
                    learningOutcomes: Array.from(
                        new Set(topic.learningOutcomes ?? [])
                    ),
                    sourcePageNumber: topic.sourcePageNumber ?? null,
                    origin: topic.origin ?? "user_added",
                    order: tIdx,
                    subtopics: (topic.subtopics ?? []).map((sub, sIdx) => ({
                        subtopicId: sub.subtopicId || crypto.randomUUID(),
                        title: sub.title.trim(),
                        description: sub.description ?? null,
                        keywords: Array.from(new Set(sub.keywords ?? [])),
                        sourcePageNumber: sub.sourcePageNumber ?? null,
                        origin: sub.origin ?? "user_added",
                        order: sIdx,
                    })),
                })),
            })
        );

        syllabus.units = normalizedUnits;
        syllabus.revision = (syllabus.revision ?? 1) + 1;

        if (syllabus.status === "confirmed") {
            syllabus.status = "draft";
            syllabus.confirmedAt = null;
        }

        // Mark existing coverage audits for this syllabus as stale
        await CoverageAudit.updateMany(
            { syllabusId: syllabus._id, ownerId: syllabus.ownerId },
            {
                $set: {
                    isStale: true,
                    staleReason:
                        "Syllabus structure was modified after this audit ran",
                },
            }
        );
    }

    await syllabus.save();
    return formatSyllabus(syllabus, true);
};

export const confirmSyllabus = async (syllabusId: string, ownerId: string) => {
    const syllabus = await verifySyllabusOwnership(syllabusId, ownerId);

    if (syllabus.status === "processing") {
        throw new AppError(
            "Cannot confirm syllabus while extraction is still processing",
            409
        );
    }

    if (syllabus.status === "failed") {
        throw new AppError(
            "Cannot confirm a failed syllabus extraction. Reprocess or edit units first.",
            400
        );
    }

    if (countSyllabusTopics(syllabus.units ?? []) === 0) {
        throw new AppError(
            "Syllabus must contain at least one unit and one topic before confirmation",
            400
        );
    }

    syllabus.status = "confirmed";
    syllabus.confirmedAt = new Date();
    await syllabus.save();

    return formatSyllabus(syllabus, true);
};

export const deleteSyllabus = async (
    syllabusId: string,
    ownerId: string,
    storage: IStorageService = storageService
): Promise<void> => {
    const syllabus = await verifySyllabusOwnership(syllabusId, ownerId);

    await Promise.all([
        CoverageResult.deleteMany({ syllabusId, ownerId }),
        CoverageAudit.deleteMany({ syllabusId, ownerId }),
        BackgroundJob.deleteMany({ targetId: syllabusId, ownerId }),
    ]);

    const deleted = await Syllabus.findOneAndDelete({
        _id: syllabusId,
        ownerId,
    });

    if (!deleted) {
        throw new AppError("Syllabus not found", 404);
    }

    if (syllabus.storageKey) {
        await storage.deleteFile(syllabus.storageKey);
    }
};
