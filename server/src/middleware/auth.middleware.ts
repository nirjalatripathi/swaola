
import { Request, Response, NextFunction } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/User.js";

// Verify JWT token and ensure tokenVersion matches the user's current version
const protect = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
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

        if (!token) {
            res.status(401).json({
                success: false,
                message: "Authentication required",
            });
            return;
        }

        // Get JWT secret
        const jwtSecret = process.env.JWT_SECRET;

        if (!jwtSecret) {
            res.status(500).json({
                success: false,
                message: "JWT_SECRET is not configured",
            });
            return;
        }

        // Verify token signature and expiration
        let decoded: string | JwtPayload;

        try {
            decoded = jwt.verify(token, jwtSecret);
        } catch {
            res.status(401).json({
                success: false,
                message: "Invalid or expired token",
            });
            return;
        }

        // Check token payload
        if (
            typeof decoded === "string" ||
            typeof decoded.userId !== "string" ||
            !mongoose.isValidObjectId(decoded.userId)
        ) {
            res.status(401).json({
                success: false,
                message: "Invalid token",
            });
            return;
        }

        // Validate tokenVersion when present; treat legacy JWTs without it as 0
        let tokenVersion = 0;

        if (decoded.tokenVersion !== undefined) {
            if (
                typeof decoded.tokenVersion !== "number" ||
                !Number.isInteger(decoded.tokenVersion) ||
                decoded.tokenVersion < 0
            ) {
                res.status(401).json({
                    success: false,
                    message: "Invalid token",
                });
                return;
            }

            tokenVersion = decoded.tokenVersion;
        }

        // Verify user still exists and tokenVersion has not been invalidated
        const user = await User.findById(decoded.userId).select("tokenVersion");

        if (!user) {
            res.status(401).json({
                success: false,
                message: "Authentication required",
            });
            return;
        }

        const currentTokenVersion = user.tokenVersion ?? 0;

        if (tokenVersion !== currentTokenVersion) {
            res.status(401).json({
                success: false,
                message: "Session expired. Please log in again.",
            });
            return;
        }

        // Store authenticated user's ID for the next handler
        res.locals.userId = decoded.userId;

        next();
    } catch (error) {
        next(error);
    }
};

export default protect;