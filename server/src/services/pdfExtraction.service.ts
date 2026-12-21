import AppError from "../utils/AppError.js";
import { ExtractedPage } from "../utils/textChunker.js";

export interface PdfExtractionResult {
    pageCount: number;
    pages: ExtractedPage[];
}

interface PdfTextItem {
    str?: string;
    hasEOL?: boolean;
}

const buildPageText = (items: PdfTextItem[]): string => {
    let output = "";

    for (const item of items) {
        if (typeof item.str !== "string") {
            continue;
        }

        output += item.str;
        output += item.hasEOL ? "\n" : " ";
    }

    return output.replace(/[ \t]+\n/g, "\n").trim();
};

// Extract text page-by-page from a PDF buffer while preserving original page numbers
export const extractTextFromPdfBuffer = async (
    buffer: Buffer
): Promise<PdfExtractionResult> => {
    if (!buffer || buffer.length === 0) {
        throw new AppError("PDF file is empty", 400);
    }

    if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
        throw new AppError("Invalid PDF file signature", 400);
    }

    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(buffer),
        verbosity: 0,
        useWorkerFetch: false,
    });
    let pdfDocument: Awaited<typeof loadingTask.promise> | null = null;

    try {
        pdfDocument = await loadingTask.promise;
        const pageCount = pdfDocument.numPages;

        if (pageCount <= 0) {
            throw new AppError("PDF document has no pages", 422);
        }

        const pages: ExtractedPage[] = [];
        let hasExtractableText = false;

        for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
            const page = await pdfDocument.getPage(pageNumber);
            const textContent = await page.getTextContent();
            const text = buildPageText(textContent.items as PdfTextItem[]);

            if (text.length > 0) {
                hasExtractableText = true;
            }

            pages.push({ pageNumber, text });
        }

        if (!hasExtractableText) {
            throw new AppError(
                "PDF contains no extractable text (it may be empty or scanned)",
                422
            );
        }

        return { pageCount, pages };
    } catch (error) {
        if (error instanceof AppError) {
            throw error;
        }

        throw new AppError(
            "Unable to read PDF file. It may be corrupted or password-protected",
            422
        );
    } finally {
        if (pdfDocument) {
            await pdfDocument.cleanup();
        }
        await loadingTask.destroy();
    }
};
