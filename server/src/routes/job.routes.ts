import { Router } from "express";
import {
    cancelJobHandler,
    getJobHandler,
} from "../controllers/job.controller.js";
import protect from "../middleware/auth.middleware.js";

const router = Router();

router.use(protect);

router.get("/:id", getJobHandler);
router.post("/:id/cancel", cancelJobHandler);

export default router;
