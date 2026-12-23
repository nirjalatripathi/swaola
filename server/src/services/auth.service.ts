
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import AppError from "../utils/AppError.js";

interface RegisterInput {
    name: string;
    email: string;
    password: string;
    preferredLanguage?: "en" | "ne";
}

interface LoginInput {
    email: string;
    password: string;
}

// Register a new user
const registerUser = async (input: RegisterInput) => {
    const { name, email, password, preferredLanguage = "en" } = input;

    // Check if the email is already registered
    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await User.findOne({
        email: normalizedEmail,
    });

    if (existingUser) {
        throw new Error("Email is already registered");
    }

    // Hash the password before saving
    const passwordHash = await bcrypt.hash(password, 12);

    // Create the user
    const user = await User.create({
        name: name.trim(),
        email: normalizedEmail,
        passwordHash,
        preferredLanguage,
    });

    // Return only safe user information
    return {
        id: user._id,
        name: user.name,
        email: user.email,
        preferredLanguage: user.preferredLanguage,
        createdAt: user.createdAt,
    };
};

// Login an existing user
export const loginUser = async (input: LoginInput) => {
    const { email, password } = input;

    // Normalize email
    const normalizedEmail = email.trim().toLowerCase();

    // Find user and explicitly include passwordHash
    const user = await User.findOne({
        email: normalizedEmail,
    }).select("+passwordHash");

    // Check whether user exists
    if (!user) {
        throw new Error("Invalid email or password");
    }

    // Compare entered password with stored password hash
    const isPasswordValid = await bcrypt.compare(
        password,
        user.passwordHash
    );

    if (!isPasswordValid) {
        throw new Error("Invalid email or password");
    }

    // Get JWT secret from environment variables
    const jwtSecret = process.env.JWT_SECRET;

    if (!jwtSecret) {
        throw new Error("JWT_SECRET is not configured");
    }

    // Generate JWT token
    const expiresIn = (process.env.JWT_EXPIRES_IN ||
        "1d") as jwt.SignOptions["expiresIn"];

    const token = jwt.sign(
        {
            userId: user._id.toString(),
            tokenVersion: user.tokenVersion ?? 0,
        },
        jwtSecret,
        { expiresIn }
    );

    // Return token and safe user information
    return {
        token,
        user: {
            id: user._id,
            name: user.name,
            email: user.email,
            preferredLanguage: user.preferredLanguage,
        },
    };
};


// Get currently authenticated user
export const getCurrentUser = async (userId: string) => {
    const user = await User.findById(userId);

    if (!user) {
        throw new AppError("User not found", 404);
    }

    // Return safe user information
    return {
        id: user._id,
        name: user.name,
        email: user.email,
        preferredLanguage: user.preferredLanguage,
        createdAt: user.createdAt,
    };
};

export default registerUser;