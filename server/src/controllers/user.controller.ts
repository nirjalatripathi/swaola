import { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import {
    updateUserProfile,
    changeUserPassword,
} from "../services/user.service.js";
import {
    updateProfileSchema,
    changePasswordSchema,
} from "../validators/user.validation.js";

const sendValidationError = (res: Response, error: ZodError): void => {
    res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
        })),
    });
};

// Update currently authenticated user's profile
export const updateMe = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const validationResult = updateProfileSchema.safeParse(req.body);

        if (!validationResult.success) {
            sendValidationError(res, validationResult.error);
            return;
        }

        const userId = res.locals.userId as string;

        const user = await updateUserProfile(userId, validationResult.data);

        res.status(200).json({
            success: true,
            message: "Profile updated successfully",
            user,
        });
    } catch (error) {
        next(error);
    }
};

// Change currently authenticated user's password
export const changePassword = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const validationResult = changePasswordSchema.safeParse(req.body);

        if (!validationResult.success) {
            sendValidationError(res, validationResult.error);
            return;
        }

        const userId = res.locals.userId as string;

        await changeUserPassword(userId, validationResult.data);

        res.status(200).json({
            success: true,
            message: "Password changed successfully. Please log in again.",
        });
    } catch (error) {
        next(error);
    }
};
