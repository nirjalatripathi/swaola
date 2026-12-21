import { z } from "zod";

export const documentListQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(50).optional().default(10),
    status: z
        .enum(["uploaded", "processing", "completed", "failed"])
        .optional(),
});

export type DocumentListQueryInput = z.infer<typeof documentListQuerySchema>;
