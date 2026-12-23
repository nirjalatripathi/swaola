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
import protect from "../middleware/auth.middleware.js";
import { uploadSinglePdf } from "../middleware/upload.middleware.js";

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

// Semantic search within workspace
router.post("/:id/search", searchWorkspace);

// RAG chat within workspace
router.post("/:id/chat", chatInWorkspaceHandler);

export default router;
