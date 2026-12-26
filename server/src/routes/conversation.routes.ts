import { Router } from "express";
import {
    deleteConversation,
    getConversation,
    listConversations,
} from "../controllers/chat.controller.js";
import protect from "../middleware/auth.middleware.js";

const router = Router();

// All conversation routes require authentication
router.use(protect);

router.get("/", listConversations);
router.get("/:id", getConversation);
router.delete("/:id", deleteConversation);

export default router;
