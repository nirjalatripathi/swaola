import express from "express";
import cors from "cors";

const app = express();

// Allow requests from our React frontend
app.use(cors({ origin: "http://localhost:5173" }));

// Allow the backend to read JSON data
app.use(express.json());

// Health-check route
app.get("/api/health", (_req, res) => {
    res.status(200).json({
        success: true,
        message: "Swaola API is running",
    });
});

export default app;