import { Router } from "express";
import {
    deleteCoverageAuditHandler,
    getCoverageAuditHandler,
    getCoverageAuditProgressHandler,
    getCoverageAuditResultsHandler,
    overrideCoverageResultHandler,
} from "../controllers/coverageAudit.controller.js";
import protect from "../middleware/auth.middleware.js";

const router = Router();

router.use(protect);

router.get("/:id", getCoverageAuditHandler);
router.delete("/:id", deleteCoverageAuditHandler);
router.get("/:id/progress", getCoverageAuditProgressHandler);
router.get("/:id/results", getCoverageAuditResultsHandler);
router.patch("/:id/results/:topicId/override", overrideCoverageResultHandler);

export default router;
