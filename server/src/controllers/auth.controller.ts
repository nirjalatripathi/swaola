
import { Request, Response, NextFunction } from "express";
import registerUser from "../services/auth.service.js";
import { registerSchema } from "../validators/auth.validation.js";

export const register = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        // Validate incoming registration data
        const validationResult = registerSchema.safeParse(req.body);

        if (!validationResult.success) {
            res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: validationResult.error.issues.map((issue) => ({
                    field: issue.path.join("."),
                    message: issue.message,
                })),
            });
            return;
        }

        // Register the validated user
        const user = await registerUser(validationResult.data);

        res.status(201).json({
            success: true,
            message: "Account created successfully",
            user,
        });
    } catch (error) {
        next(error);
    }
};
