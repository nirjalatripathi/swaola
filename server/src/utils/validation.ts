import { Response } from "express";
import { ZodError } from "zod";

export const sendValidationError = (res: Response, error: ZodError): void => {
    res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
        })),
    });
};
