import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import AppError from "../utils/AppError.js";

export interface SaveFileInput {
    buffer: Buffer;
    ownerId: string;
    workspaceId: string;
}

export interface SaveFileResult {
    storageKey: string;
}

// Storage interface ready for local disk now and R2/S3 later
export interface IStorageService {
    saveFile(input: SaveFileInput): Promise<SaveFileResult>;
    readFile(storageKey: string): Promise<Buffer>;
    deleteFile(storageKey: string): Promise<void>;
    exists(storageKey: string): Promise<boolean>;
}

export class LocalStorageService implements IStorageService {
    private readonly baseDir: string;

    constructor(baseDir?: string) {
        this.baseDir = path.resolve(
            baseDir ||
                process.env.LOCAL_UPLOAD_DIR ||
                path.join(process.cwd(), "uploads")
        );
    }

    private resolveSafePath(storageKey: string): string {
        const normalizedKey = path.normalize(storageKey);
        const resolvedPath = path.resolve(this.baseDir, normalizedKey);
        const basePrefix = this.baseDir.endsWith(path.sep)
            ? this.baseDir
            : `${this.baseDir}${path.sep}`;

        if (!resolvedPath.startsWith(basePrefix)) {
            throw new AppError("Invalid storage path", 400);
        }

        return resolvedPath;
    }

    async saveFile(input: SaveFileInput): Promise<SaveFileResult> {
        const uniqueFilename = `${crypto.randomUUID()}.pdf`;
        // Always generate a UUID-based key; never trust original filenames on disk
        const storageKey = path.posix.join(
            input.ownerId,
            input.workspaceId,
            uniqueFilename
        );
        const targetPath = this.resolveSafePath(storageKey);

        await fs.mkdir(path.dirname(targetPath), { recursive: true });
        await fs.writeFile(targetPath, input.buffer);

        return { storageKey };
    }

    async readFile(storageKey: string): Promise<Buffer> {
        const targetPath = this.resolveSafePath(storageKey);
        try {
            return await fs.readFile(targetPath);
        } catch (error) {
            const err = error as NodeJS.ErrnoException;
            if (err.code === "ENOENT") {
                throw new AppError("Stored PDF file not found", 404);
            }
            throw error;
        }
    }

    async deleteFile(storageKey: string): Promise<void> {
        const targetPath = this.resolveSafePath(storageKey);
        try {
            await fs.unlink(targetPath);
        } catch (error) {
            const err = error as NodeJS.ErrnoException;
            if (err.code !== "ENOENT") {
                throw error;
            }
        }
    }

    async exists(storageKey: string): Promise<boolean> {
        const targetPath = this.resolveSafePath(storageKey);
        try {
            await fs.access(targetPath);
            return true;
        } catch {
            return false;
        }
    }
}

export const storageService: IStorageService = new LocalStorageService();
