
import { Request, Response, NextFunction } from "express";
import registerUser, {
    loginUser,
    getCurrentUser,
} from "../services/auth.service.js";
import {
    registerSchema,
    loginSchema,
} from "../validators/auth.validation.js";

// Register a new user
export const register = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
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

// Login an existing user
export const login = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const validationResult = loginSchema.safeParse(req.body);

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

        const result = await loginUser(validationResult.data);

        res.status(200).json({
            success: true,
            message: "Login successful",
            token: result.token,
            user: result.user,
        });
    } catch (error) {
        next(error);
    }
};

// Get currently authenticated user
export const getMe = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const userId = res.locals.userId as string;

        const user = await getCurrentUser(userId);

        res.status(200).json({
            success: true,
            message: "User profile fetched successfully",
            user,
        });
    } catch (error) {
        next(error);
    }
};