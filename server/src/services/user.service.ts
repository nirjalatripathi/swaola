import bcrypt from "bcrypt";
import User, { IUser } from "../models/User.js";
import AppError from "../utils/AppError.js";
import {
    UpdateProfileInput,
    ChangePasswordInput,
} from "../validators/user.validation.js";

const formatSafeUser = (user: IUser) => ({
    id: user._id,
    name: user.name,
    email: user.email,
    preferredLanguage: user.preferredLanguage,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
});

// Update the authenticated user's profile
export const updateUserProfile = async (
    userId: string,
    input: UpdateProfileInput
) => {
    const user = await User.findById(userId);

    if (!user) {
        throw new AppError("User not found", 404);
    }

    if (input.name !== undefined) {
        user.name = input.name.trim();
    }

    if (input.preferredLanguage !== undefined) {
        user.preferredLanguage = input.preferredLanguage;
    }

    await user.save();

    return formatSafeUser(user);
};

// Change the authenticated user's password and invalidate old JWTs
export const changeUserPassword = async (
    userId: string,
    input: ChangePasswordInput
): Promise<void> => {
    const user = await User.findById(userId).select("+passwordHash");

    if (!user) {
        throw new AppError("User not found", 404);
    }

    const isCurrentPasswordValid = await bcrypt.compare(
        input.currentPassword,
        user.passwordHash
    );

    if (!isCurrentPasswordValid) {
        throw new AppError("Current password is incorrect", 400);
    }

    const newPasswordHash = await bcrypt.hash(input.newPassword, 12);

    // Update passwordHash and increment tokenVersion together in one save
    user.passwordHash = newPasswordHash;
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;

    await user.save();
};
