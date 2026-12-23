import { z } from "zod";

export const createWorkspaceSchema = z.object({
    name: z
        .string()
        .trim()
        .min(2, "Workspace name must be at least 2 characters")
        .max(100, "Workspace name cannot exceed 100 characters"),

    description: z
        .string()
        .trim()
        .max(500, "Description cannot exceed 500 characters")
        .optional()
        .default(""),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

export const updateWorkspaceSchema = z
    .object({
        name: z
            .string()
            .trim()
            .min(2, "Workspace name must be at least 2 characters")
            .max(100, "Workspace name cannot exceed 100 characters")
            .optional(),

        description: z
            .string()
            .trim()
            .max(500, "Description cannot exceed 500 characters")
            .optional(),
    })
    .refine(
        (data) => data.name !== undefined || data.description !== undefined,
        {
            message:
                "At least one field (name or description) must be provided",
        }
    );

export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;

export const workspacePaginationSchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(50).optional().default(10),
});

export type WorkspacePaginationInput = z.infer<typeof workspacePaginationSchema>;
