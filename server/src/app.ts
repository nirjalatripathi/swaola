
import express from "express";
import cors from "cors";
import helmet from "helmet";
import authRoutes from "./routes/auth.routes.js";
import userRoutes from "./routes/user.routes.js";
import workspaceRoutes from "./routes/workspace.routes.js";
import documentRoutes from "./routes/document.routes.js";
import conversationRoutes from "./routes/conversation.routes.js";
import syllabusRoutes from "./routes/syllabus.routes.js";
import coverageAuditRoutes from "./routes/coverageAudit.routes.js";
import jobRoutes from "./routes/job.routes.js";
import { buildOpenApiSpec } from "./docs/openapi.js";
import AppError from "./utils/AppError.js";

const app = express();

// Security middleware (Scalar API reference UI uses external CDN scripts so its route relaxes CSP only)
const defaultHelmet = helmet();
const docsHelmet = helmet({ contentSecurityPolicy: false });
app.use((req, res, next) => {
    if (req.path === "/api/docs" || req.path.startsWith("/api/docs/")) {
        docsHelmet(req, res, next);
        return;
    }
    defaultHelmet(req, res, next);
});

// CORS configuration
app.use(
    cors({
        origin: process.env.CLIENT_URL || "http://localhost:5173",
    })
);

// Allow larger JSON payloads specifically on syllabus paste/edit endpoints (up to 100kb)
app.use(
    ["/api/syllabi", "/api/workspaces/:id/syllabi"],
    express.json({ limit: "100kb" })
);

// Parse incoming JSON data safely for all remaining endpoints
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

// Syllabus & Coverage Audit & Background Job routes
app.use("/api/syllabi", syllabusRoutes);
app.use("/api/coverage-audits", coverageAuditRoutes);
app.use("/api/jobs", jobRoutes);

// OpenAPI JSON specification
app.get("/api/openapi.json", (req, res) => {
    const serverUrl = `${req.protocol}://${req.get("host") || "localhost:5000"}`;
    res.status(200).json(buildOpenApiSpec(serverUrl));
});

// Interactive Scalar API documentation
let cachedScalarHandler: express.RequestHandler | null = null;
app.get("/api/docs", async (req, res, next) => {
    try {
        if (!cachedScalarHandler) {
            const { apiReference } = await import(
                "@scalar/express-api-reference"
            );
            cachedScalarHandler = apiReference({
                url: "/api/openapi.json",
                theme: "purple",
            }) as unknown as express.RequestHandler;
        }
        cachedScalarHandler(req, res, next);
    } catch (error) {
        next(error);
    }
});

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
        type?: string;
        keyPattern?: Record<string, unknown>;
    },
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
) => {
    console.error(err);

    if (err.type === "entity.too.large" || err.status === 413) {
        res.status(413).json({
            success: false,
            message: "Request payload exceeds the allowed size limit",
        });
        return;
    }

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