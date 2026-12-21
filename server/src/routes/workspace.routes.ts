import { Router } from "express";
import {
    create,
    getAll,
    getOne,
    update,
    remove,
} from "../controllers/workspace.controller.js";
import protect from "../middleware/auth.middleware.js";

const router = Router();

// All workspace routes require authentication
router.use(protect);

router.post("/", create);
router.get("/", getAll);
router.get("/:id", getOne);
router.patch("/:id", update);
router.delete("/:id", remove);

export default router;
