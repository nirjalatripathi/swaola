import path from "node:path";
import AppError from "./AppError.js";

export const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_PDF_MIME_TYPE = "application/pdf";
const PDF_MAGIC_HEADER = "%PDF-";

export const sanitizeOriginalFilename = (filename: string): string => {
    const baseName = path.basename(filename).replace(/[\x00-\x1f\x7f]/g, "");
    return baseName.slice(0, 255) || "document.pdf";
};

export const validateUploadedPdf = (
    file: Express.Multer.File | undefined
): Express.Multer.File => {
    if (!file) {
        throw new AppError("PDF file is required", 400);
    }

    if (!file.buffer || file.buffer.length === 0 || file.size <= 0) {
        throw new AppError("Uploaded PDF file is empty", 400);
    }

    if (file.size > MAX_PDF_SIZE_BYTES) {
        throw new AppError("PDF file exceeds the 10MB size limit", 400);
    }

    const extension = path.extname(file.originalname).toLowerCase();
    if (extension !== ".pdf") {
        throw new AppError("Only .pdf files are allowed", 400);
    }

    if (file.mimetype !== ALLOWED_PDF_MIME_TYPE) {
        throw new AppError(
            "Invalid file MIME type. Only application/pdf is allowed",
            400
        );
    }

    const header = file.buffer.subarray(0, PDF_MAGIC_HEADER.length).toString("ascii");
    if (header !== PDF_MAGIC_HEADER) {
        throw new AppError(
            "Invalid PDF file signature. File content does not match PDF format",
            400
        );
    }

    return file;
};
