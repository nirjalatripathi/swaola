import { Router } from "express";
import {
    updateMe,
    changePassword,
} from "../controllers/user.controller.js";
import protect from "../middleware/auth.middleware.js";

const router = Router();

// All user management routes require a valid JWT
router.use(protect);

// Update logged-in user's profile
router.patch("/me", updateMe);

// Change logged-in user's password
router.patch("/me/password", changePassword);

export default router;
