
import express from "express";
import cors from "cors";
import helmet from "helmet";
import authRoutes from "./routes/auth.routes.js";

const app = express();

app.use(helmet());

app.use(
    cors({
        origin: process.env.CLIENT_URL || "http://localhost:5173",
    })
);

app.use(express.json({ limit: "10kb" }));

// Authentication routes
app.use("/api/auth", authRoutes);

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
    err: Error & { code?: number },
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
) => {
    console.error(err);

    // Handle duplicate email errors
    if (
        err.message === "Email is already registered" ||
        err.code === 11000
    ) {
        res.status(409).json({
            success: false,
            message: "Email is already registered",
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
