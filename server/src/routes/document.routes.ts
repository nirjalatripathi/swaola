import { Router } from "express";
import {
    getOne,
    remove,
    processOne,
    getChunks,
} from "../controllers/document.controller.js";
import protect from "../middleware/auth.middleware.js";

const router = Router();

// All document routes require authentication
router.use(protect);

router.get("/:id", getOne);
router.delete("/:id", remove);
router.post("/:id/process", processOne);
router.get("/:id/chunks", getChunks);

export default router;
