import { Router } from "express";
import {
    create,
    getAll,
    getOne,
    update,
    remove,
} from "../controllers/workspace.controller.js";
import {
    uploadDocument,
    listDocuments,
} from "../controllers/document.controller.js";
import { searchWorkspace } from "../controllers/search.controller.js";
import { chatInWorkspaceHandler } from "../controllers/chat.controller.js";
import {
    createSyllabusHandler,
    listSyllabiHandler,
} from "../controllers/syllabus.controller.js";
import {
    createCoverageAuditHandler,
    listCoverageAuditsHandler,
} from "../controllers/coverageAudit.controller.js";
import { listWorkspaceJobsHandler } from "../controllers/job.controller.js";
import protect from "../middleware/auth.middleware.js";
import { aiEndpointRateLimiter } from "../middleware/rateLimit.middleware.js";
import {
    optionalSinglePdfUpload,
    uploadSinglePdf,
} from "../middleware/upload.middleware.js";

const router = Router();

// All workspace routes require authentication
router.use(protect);

router.post("/", create);
router.get("/", getAll);
router.get("/:id", getOne);
router.patch("/:id", update);
router.delete("/:id", remove);

// Workspace-scoped document routes
router.post("/:id/documents", uploadSinglePdf, uploadDocument);
router.get("/:id/documents", listDocuments);

// Semantic search & RAG chat within workspace (rate-limited for AI cost control)
router.post("/:id/search", aiEndpointRateLimiter, searchWorkspace);
router.post("/:id/chat", aiEndpointRateLimiter, chatInWorkspaceHandler);

// Workspace-scoped syllabus map routes
router.post(
    "/:id/syllabi",
    aiEndpointRateLimiter,
    optionalSinglePdfUpload,
    createSyllabusHandler
);
router.get("/:id/syllabi", listSyllabiHandler);

// Workspace-scoped coverage audit routes
router.post(
    "/:id/coverage-audits",
    aiEndpointRateLimiter,
    createCoverageAuditHandler
);
router.get("/:id/coverage-audits", listCoverageAuditsHandler);

// Workspace background jobs
router.get("/:id/jobs", listWorkspaceJobsHandler);

export default router;
