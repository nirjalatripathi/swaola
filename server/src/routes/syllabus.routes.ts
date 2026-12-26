import { Router } from "express";
import {
    confirmSyllabusHandler,
    deleteSyllabusHandler,
    getSyllabusHandler,
    reprocessSyllabusHandler,
    updateSyllabusHandler,
} from "../controllers/syllabus.controller.js";
import protect from "../middleware/auth.middleware.js";
import { aiEndpointRateLimiter } from "../middleware/rateLimit.middleware.js";

const router = Router();

router.use(protect);

router.get("/:id", getSyllabusHandler);
router.patch("/:id", updateSyllabusHandler);
router.delete("/:id", deleteSyllabusHandler);
router.post("/:id/confirm", confirmSyllabusHandler);
router.post("/:id/reprocess", aiEndpointRateLimiter, reprocessSyllabusHandler);

export default router;
