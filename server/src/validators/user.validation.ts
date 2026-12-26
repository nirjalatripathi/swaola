import { z } from "zod";

// Update profile validation
export const updateProfileSchema = z
    .object({
        name: z
            .string()
            .trim()
            .min(2, "Name must be at least 2 characters")
            .max(50, "Name cannot exceed 50 characters")
            .optional(),

        preferredLanguage: z.enum(["en", "ne"]).optional(),
    })
    .refine(
        (data) =>
            data.name !== undefined || data.preferredLanguage !== undefined,
        {
            message:
                "At least one field (name or preferredLanguage) must be provided",
        }
    );

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

// Change password validation
export const changePasswordSchema = z
    .object({
        currentPassword: z
            .string()
            .min(1, "Current password is required"),

        newPassword: z
            .string()
            .min(8, "New password must be at least 8 characters")
            .max(128, "New password cannot exceed 128 characters"),
    })
    .refine((data) => data.newPassword !== data.currentPassword, {
        message: "New password must be different from current password",
        path: ["newPassword"],
    });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
