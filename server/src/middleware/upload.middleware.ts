import { Request, Response, NextFunction } from "express";
import multer, { MulterError } from "multer";
import AppError from "../utils/AppError.js";
import { MAX_PDF_SIZE_BYTES } from "../utils/pdfValidation.js";

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_PDF_SIZE_BYTES,
        files: 1,
    },
});

export const uploadSinglePdf = (
    req: Request,
    res: Response,
    next: NextFunction
): void => {
    upload.single("file")(req, res, (err: unknown) => {
        if (!err) {
            next();
            return;
        }

        if (err instanceof MulterError) {
            if (err.code === "LIMIT_FILE_SIZE") {
                next(new AppError("PDF file exceeds the 10MB size limit", 400));
                return;
            }
            if (err.code === "LIMIT_UNEXPECTED_FILE") {
                next(
                    new AppError(
                        "Unexpected upload field. Please upload the PDF under the 'file' field",
                        400
                    )
                );
                return;
            }
            next(new AppError(`File upload error: ${err.message}`, 400));
            return;
        }

        next(err);
    });
};

// Parse multipart 'file' only when multipart/form-data is sent; otherwise pass JSON through
export const optionalSinglePdfUpload = (
    req: Request,
    res: Response,
    next: NextFunction
): void => {
    if (req.is("multipart/form-data")) {
        uploadSinglePdf(req, res, next);
        return;
    }
    next();
};
