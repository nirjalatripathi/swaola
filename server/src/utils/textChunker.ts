export interface ExtractedPage {
    pageNumber: number;
    text: string;
}

export interface TextChunk {
    chunkIndex: number;
    pageNumber: number;
    text: string;
}

export interface ChunkingOptions {
    chunkSize?: number;
    chunkOverlap?: number;
}

const DEFAULT_CHUNK_SIZE = 1000;
const DEFAULT_CHUNK_OVERLAP = 150;

const normalizePageText = (rawText: string): string => {
    return rawText
        .replace(/\r\n/g, "\n")
        .replace(/[ \t]+/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
};

const findSplitPoint = (text: string, start: number, maxEnd: number): number => {
    if (maxEnd >= text.length) {
        return text.length;
    }

    const minPreferred = start + Math.floor((maxEnd - start) * 0.5);
    const slice = text.slice(start, maxEnd);

    const boundaries = ["\n\n", "\n", ". ", "? ", "! ", " "];
    for (const separator of boundaries) {
        const idx = slice.lastIndexOf(separator);
        if (idx !== -1 && start + idx >= minPreferred) {
            return start + idx + separator.length;
        }
    }

    return maxEnd;
};

const splitSinglePageText = (
    text: string,
    chunkSize: number,
    chunkOverlap: number
): string[] => {
    const chunks: string[] = [];
    let start = 0;

    while (start < text.length) {
        const maxEnd = Math.min(start + chunkSize, text.length);
        const end = findSplitPoint(text, start, maxEnd);
        const piece = text.slice(start, end).trim();

        if (piece.length > 0) {
            chunks.push(piece);
        }

        if (end >= text.length) {
            break;
        }

        let nextStart = Math.max(end - chunkOverlap, start + 1);
        // Snap overlap start forward to the next word boundary if inside a word
        if (nextStart > 0 && text[nextStart - 1] !== " " && text[nextStart] !== " ") {
            const nextSpace = text.indexOf(" ", nextStart);
            if (nextSpace !== -1 && nextSpace < end) {
                nextStart = nextSpace + 1;
            }
        }

        start = nextStart;
    }

    return chunks;
};

// Split extracted pages into chunks while strictly preserving each chunk's pageNumber
export const chunkExtractedPages = (
    pages: ExtractedPage[],
    options: ChunkingOptions = {}
): TextChunk[] => {
    const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
    const chunkOverlap = Math.min(
        options.chunkOverlap ?? DEFAULT_CHUNK_OVERLAP,
        Math.floor(chunkSize / 2)
    );

    const result: TextChunk[] = [];
    let chunkIndex = 0;

    for (const page of pages) {
        const cleaned = normalizePageText(page.text);
        if (!cleaned) {
            continue;
        }

        const pageChunks = splitSinglePageText(cleaned, chunkSize, chunkOverlap);
        for (const text of pageChunks) {
            result.push({
                chunkIndex,
                pageNumber: page.pageNumber,
                text,
            });
            chunkIndex += 1;
        }
    }

    return result;
};
