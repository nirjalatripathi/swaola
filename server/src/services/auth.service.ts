
import bcrypt from "bcrypt";
import User from "../models/User.js";

interface RegisterInput {
    name: string;
    email: string;
    password: string;
    preferredLanguage?: "en" | "ne";
}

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

export default registerUser;
