import "dotenv/config";
import app from "./app.js";
import connectDatabase from "./config/database.js";
import { startJobWorker, stopJobWorker } from "./services/jobQueue.service.js";
import { logger } from "./utils/logger.js";

const PORT = process.env.PORT || 5000;

const startServer = async () => {
    await connectDatabase();

    if (process.env.JOB_WORKER_EMBEDDED !== "false") {
        startJobWorker("api-embedded");
    }

    const server = app.listen(PORT, () => {
        logger.info({ port: PORT }, `Swaola API running on http://localhost:${PORT}`);
    });

    const shutdown = (signal: string) => {
        logger.info({ signal }, "Shutting down Swaola API");
        stopJobWorker();
        server.close(() => process.exit(0));
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
};

startServer();
