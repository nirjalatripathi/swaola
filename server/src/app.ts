
import express from "express";
import cors from "cors";
import helmet from "helmet";
import authRoutes from "./routes/auth.routes.js";
import userRoutes from "./routes/user.routes.js";
import workspaceRoutes from "./routes/workspace.routes.js";
import documentRoutes from "./routes/document.routes.js";
import conversationRoutes from "./routes/conversation.routes.js";
import AppError from "./utils/AppError.js";

const app = express();

// Security middleware
app.use(helmet());

// CORS configuration
app.use(
    cors({
        origin: process.env.CLIENT_URL || "http://localhost:5173",
    })
);

// Parse incoming JSON data
app.use(express.json({ limit: "10kb" }));

// Authentication routes
app.use("/api/auth", authRoutes);

// User management routes
app.use("/api/users", userRoutes);

// Workspace routes
app.use("/api/workspaces", workspaceRoutes);

// Document routes
app.use("/api/documents", documentRoutes);

// Conversation routes
app.use("/api/conversations", conversationRoutes);

// Health check
app.get("/api/health", (_req, res) => {
    res.status(200).json({
        success: true,
        message: "Swaola API is running",
    });
});

// Handle unknown routes
app.use((_req, res) => {
    res.status(404).json({
        success: false,
        message: "Route not found",
    });
});

// Centralized error handler
app.use((
    err: Error & {
        code?: number;
        status?: number;
        keyPattern?: Record<string, unknown>;
    },
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
) => {
    console.error(err);

    // Handle malformed JSON bodies
    if (err instanceof SyntaxError && err.status === 400) {
        res.status(400).json({
            success: false,
            message: "Invalid JSON payload",
        });
        return;
    }

    // Handle operational application errors
    if (err instanceof AppError) {
        res.status(err.statusCode).json({
            success: false,
            message: err.message,
        });
        return;
    }

    // Handle invalid MongoDB ObjectId errors
    if (err.name === "CastError") {
        res.status(400).json({
            success: false,
            message: "Invalid resource identifier",
        });
        return;
    }

    // Handle Mongoose schema validation errors
    if (err.name === "ValidationError") {
        res.status(400).json({
            success: false,
            message: err.message,
        });
        return;
    }

    // Handle duplicate email or unique key errors
    if (err.message === "Email is already registered") {
        res.status(409).json({
            success: false,
            message: "Email is already registered",
        });
        return;
    }

    if (err.code === 11000) {
        const message = err.keyPattern?.email
            ? "Email is already registered"
            : "Duplicate resource already exists";
        res.status(409).json({
            success: false,
            message,
        });
        return;
    }

    // Handle invalid login credentials
    if (err.message === "Invalid email or password") {
        res.status(401).json({
            success: false,
            message: "Invalid email or password",
        });
        return;
    }

    // Handle other errors
    res.status(500).json({
        success: false,
        message: "Internal server error",
    });
});

export default app;