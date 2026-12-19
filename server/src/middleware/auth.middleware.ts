
import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";

// Verify JWT token
const protect = (
    req: Request,
    res: Response,
    next: NextFunction
): void => {
    try {
        // Get token from Authorization header
        const authHeader = req.headers.authorization;

        // Check whether token exists
        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            res.status(401).json({
                success: false,
                message: "Authentication required",
            });
            return;
        }

        // Extract token
        const token = authHeader.split(" ")[1];

        // Get JWT secret
        const jwtSecret = process.env.JWT_SECRET;

        if (!jwtSecret) {
            res.status(500).json({
                success: false,
                message: "JWT_SECRET is not configured",
            });
            return;
        }

        // Verify token
        const decoded = jwt.verify(token, jwtSecret);

        // Check token payload
        if (
            typeof decoded === "string" ||
            typeof decoded.userId !== "string"
        ) {
            res.status(401).json({
                success: false,
                message: "Invalid token",
            });
            return;
        }

        // Store authenticated user's ID for the next handler
        res.locals.userId = decoded.userId;

        next();
    } catch {
        res.status(401).json({
            success: false,
            message: "Invalid or expired token",
        });
    }
};

export default protect;