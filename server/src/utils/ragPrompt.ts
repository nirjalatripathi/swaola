import { LlmChatTurn } from "../services/llm/llmProvider.interface.js";
import { SemanticSearchResultItem } from "../services/semanticSearch.service.js";

export interface CitationItem {
    documentId: string;
    documentName: string;
    pageNumber: number;
    chunkId: string;
    score: number;
}

export const INSUFFICIENT_EVIDENCE_TAG = "[INSUFFICIENT_EVIDENCE]";

const NEPALI_SCRIPT_REGEX = /[\u0900-\u097F]/;

export const isNepaliText = (text: string): boolean =>
    NEPALI_SCRIPT_REGEX.test(text);

export const getInsufficientEvidenceMessage = (
    question: string,
    preferredLanguage: "en" | "ne" = "en"
): string => {
    if (isNepaliText(question) || preferredLanguage === "ne") {
        return "तपाईंको वर्कस्पेसमा अपलोड गरिएका कागजातहरूमा यस प्रश्नको उत्तर दिन पर्याप्त जानकारी भेटिएन। कृपया सान्दर्भिक PDF अपलोड गर्नुहोस् वा फरक प्रश्न सोध्नुहोस्।";
    }

    return "The uploaded documents in this workspace do not contain sufficient information to answer your question. Please upload a relevant PDF or try rephrasing your question.";
};

export const buildRagSystemInstruction = (
    preferredLanguage: "en" | "ne" = "en"
): string => {
    const languageGuidance =
        preferredLanguage === "ne"
            ? "If the student asks in Nepali or their preferred language is Nepali, answer clearly in Nepali unless they ask in English."
            : "Answer in the same language as the student's question (English or Nepali).";

    return [
        "You are Swaola, an academic study assistant helping students understand their uploaded PDF documents.",
        "STRICT GROUNDING RULES:",
        "1. Answer ONLY using facts explicitly supported by the provided 'Retrieved Document Excerpts'.",
        "2. Do NOT use outside knowledge or guess missing details.",
        "3. Never invent document names, page numbers, or citations.",
        `4. If the provided excerpts do not contain enough information to answer the question, start your response with "${INSUFFICIENT_EVIDENCE_TAG}" followed by a clear explanation that the uploaded documents lack sufficient evidence, and do NOT include any [Source N] markers.`,
        `5. ${languageGuidance}`,
        "6. When you have sufficient evidence, keep your explanation clear and reference only the source numbers (e.g., [Source 1]) from the current 'Retrieved Document Excerpts' that you actually used.",
    ].join("\n");
};

export const buildGroundedUserPrompt = (
    question: string,
    chunks: SemanticSearchResultItem[]
): string => {
    const sourcesBlock = chunks
        .map(
            (chunk, index) =>
                `[Source ${index + 1} | Document: ${chunk.documentName} | Page: ${chunk.pageNumber}]\n${chunk.text}`
        )
        .join("\n\n---\n\n");

    return `Retrieved Document Excerpts:\n${sourcesBlock}\n\nStudent Question:\n${question}`;
};

export const buildRetrievalQuery = (
    question: string,
    history: LlmChatTurn[]
): string => {
    const cleanQuestion = question.trim();
    if (history.length === 0) {
        return cleanQuestion;
    }

    const words = cleanQuestion.split(/\s+/);
    const hasFollowUpCue =
        words.length <= 10 ||
        /\b(it|this|that|they|them|those|these|more|example|simplify|elaborate|why|how)\b/i.test(
            cleanQuestion
        );

    if (!hasFollowUpCue) {
        return cleanQuestion;
    }

    const lastUserTurn = [...history]
        .reverse()
        .find((turn) => turn.role === "user");

    if (!lastUserTurn) {
        return cleanQuestion;
    }

    const combined = `${lastUserTurn.content.trim()} ${cleanQuestion}`;
    return combined.slice(0, 1000);
};

export const buildCitationsFromChunks = (
    chunks: SemanticSearchResultItem[]
): CitationItem[] => {
    const seenChunkIds = new Set<string>();
    const citations: CitationItem[] = [];

    for (const chunk of chunks) {
        if (seenChunkIds.has(chunk.chunkId)) {
            continue;
        }
        seenChunkIds.add(chunk.chunkId);
        citations.push({
            documentId: chunk.documentId,
            documentName: chunk.documentName,
            pageNumber: chunk.pageNumber,
            chunkId: chunk.chunkId,
            score: chunk.score,
        });
    }

    return citations;
};

const SOURCE_MARKER_REGEX = /\[Sources?\s*\d+(?:\s*,\s*(?:Sources?\s*)?\d+)*\]/gi;

export const stripSourceMarkers = (text: string): string => {
    return text
        .replace(SOURCE_MARKER_REGEX, "")
        .replace(/[ \t]{2,}/g, " ")
        .replace(/ ([.,;:!?])/g, "$1")
        .trim();
};

export const extractReferencedSourceNumbers = (
    text: string,
    maxSourceCount: number
): number[] => {
    const referenced: number[] = [];
    const seen = new Set<number>();

    for (const match of text.matchAll(SOURCE_MARKER_REGEX)) {
        const nums = match[0].match(/\d+/g) ?? [];
        for (const numStr of nums) {
            const num = Number(numStr);
            if (
                Number.isInteger(num) &&
                num >= 1 &&
                num <= maxSourceCount &&
                !seen.has(num)
            ) {
                seen.add(num);
                referenced.push(num);
            }
        }
    }

    return referenced;
};

export const parseGroundedAnswer = (
    rawText: string,
    retrievedChunks: SemanticSearchResultItem[]
): {
    answerText: string;
    insufficientEvidence: boolean;
    citations: CitationItem[];
} => {
    const trimmed = rawText.trim();

    if (trimmed.startsWith(INSUFFICIENT_EVIDENCE_TAG)) {
        const cleaned = stripSourceMarkers(
            trimmed.slice(INSUFFICIENT_EVIDENCE_TAG.length)
        );
        return {
            answerText:
                cleaned ||
                "The uploaded documents do not contain sufficient information to answer this question.",
            insufficientEvidence: true,
            citations: [],
        };
    }

    const referencedNumbers = extractReferencedSourceNumbers(
        trimmed,
        retrievedChunks.length
    );

    const chunksForCitations =
        referencedNumbers.length > 0
            ? referencedNumbers.map((num) => retrievedChunks[num - 1])
            : retrievedChunks;

    return {
        answerText: trimmed,
        insufficientEvidence: false,
        citations: buildCitationsFromChunks(chunksForCitations),
    };
};

export const buildConversationTitle = (question: string): string => {
    const normalized = question.trim().replace(/\s+/g, " ");
    if (normalized.length <= 80) {
        return normalized;
    }
    return `${normalized.slice(0, 77)}...`;
};
