import "dotenv/config";
import connectDatabase from "./config/database.js";
import { startJobWorker, stopJobWorker } from "./services/jobQueue.service.js";
import { logger } from "./utils/logger.js";

const runWorker = async () => {
    await connectDatabase();
    startJobWorker("standalone-worker");

    const shutdown = (signal: string) => {
        logger.info({ signal }, "Shutting down standalone Swaola job worker");
        stopJobWorker();
        process.exit(0);
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
};

void runWorker();
