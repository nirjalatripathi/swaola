
import { Router } from "express";
import {
    register,
    login,
    getMe,
} from "../controllers/auth.controller.js";
import protect from "../middleware/auth.middleware.js";

const router = Router();

// Registration route
router.post("/register", register);

// Login route
router.post("/login", login);

// Get currently authenticated user
router.get("/me", protect, getMe);

// Protected test route
router.get("/protected", protect, (_req, res) => {
    res.status(200).json({
        success: true,
        message: "You have accessed a protected route!",
        userId: res.locals.userId,
    });
});

export default router;