import { Router } from "express";
import { getOne, remove } from "../controllers/document.controller.js";
import protect from "../middleware/auth.middleware.js";

const router = Router();

// All document routes require authentication
router.use(protect);

router.get("/:id", getOne);
router.delete("/:id", remove);

export default router;
