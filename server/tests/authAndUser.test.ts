import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import app from "../src/app.js";
import User from "../src/models/User.js";
import AppError from "../src/utils/AppError.js";
import {
    registerSchema,
    loginSchema,
} from "../src/validators/auth.validation.js";
import {
    updateProfileSchema,
    changePasswordSchema,
} from "../src/validators/user.validation.js";

describe("Phase A: Auth & User Management", () => {
    let server: http.Server;
    let baseUrl: string;
    const originalJwtSecret = process.env.JWT_SECRET;
    const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;
    const originalFindById = User.findById;
    const originalFindOne = User.findOne;
    const originalCreate = User.create;

    before(async () => {
        process.env.JWT_SECRET = "test-secret-key-for-swaola-unit-tests";
        process.env.JWT_EXPIRES_IN = "2h";

        server = app.listen(0);
        await new Promise<void>((resolve) => {
            server.once("listening", () => resolve());
        });
        const address = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${address.port}`;
    });

    afterEach(() => {
        User.findById = originalFindById;
        User.findOne = originalFindOne;
        User.create = originalCreate;
    });

    after(async () => {
        process.env.JWT_SECRET = originalJwtSecret;
        process.env.JWT_EXPIRES_IN = originalJwtExpiresIn;
        await new Promise<void>((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
        });
    });

    it("AppError sets statusCode, message, and isOperational", () => {
        const error = new AppError("Workspace not found", 404);
        assert.equal(error instanceof Error, true);
        assert.equal(error instanceof AppError, true);
        assert.equal(error.message, "Workspace not found");
        assert.equal(error.statusCode, 404);
        assert.equal(error.isOperational, true);
    });

    it("validates auth and user Zod schemas properly", () => {
        assert.equal(
            registerSchema.safeParse({
                name: "  Sita Rai  ",
                email: "SITA@EXAMPLE.COM",
                password: "Password123",
            }).success,
            true
        );

        assert.equal(
            loginSchema.safeParse({
                email: "not-an-email",
                password: "123",
            }).success,
            false
        );

        assert.equal(updateProfileSchema.safeParse({}).success, false);
        assert.equal(
            updateProfileSchema.safeParse({ preferredLanguage: "fr" }).success,
            false
        );

        const validProfile = updateProfileSchema.safeParse({
            name: "  Aarav  ",
            preferredLanguage: "ne",
            email: "ignored@example.com",
        });
        assert.equal(validProfile.success, true);
        if (validProfile.success) {
            assert.deepEqual(validProfile.data, {
                name: "Aarav",
                preferredLanguage: "ne",
            });
        }

        assert.equal(
            changePasswordSchema.safeParse({
                currentPassword: "OldPassword123",
                newPassword: "OldPassword123",
            }).success,
            false
        );
    });

    it("returns 404 JSON for unknown routes and 400 for malformed JSON", async () => {
        const notFoundRes = await fetch(`${baseUrl}/api/non-existent`);
        assert.equal(notFoundRes.status, 404);
        const notFoundBody = (await notFoundRes.json()) as {
            success: boolean;
            message: string;
        };
        assert.equal(notFoundBody.success, false);
        assert.equal(notFoundBody.message, "Route not found");

        const badJsonRes = await fetch(`${baseUrl}/api/auth/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{bad json",
        });
        assert.equal(badJsonRes.status, 400);
        const badJsonBody = (await badJsonRes.json()) as {
            success: boolean;
            message: string;
        };
        assert.equal(badJsonBody.message, "Invalid JSON payload");
    });

    it("rejects missing, malformed, and invalid tokenVersion JWTs", async () => {
        const noAuthRes = await fetch(`${baseUrl}/api/users/me`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "Test" }),
        });
        assert.equal(noAuthRes.status, 401);

        const userId = new mongoose.Types.ObjectId().toString();
        for (const badVersion of [-1, 1.5, "0"]) {
            const badToken = jwt.sign(
                { userId, tokenVersion: badVersion },
                process.env.JWT_SECRET!
            );
            const res = await fetch(`${baseUrl}/api/users/me`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${badToken}`,
                },
                body: JSON.stringify({ name: "Test" }),
            });
            assert.equal(res.status, 401);
        }
    });

    it("reads JWT_EXPIRES_IN on login and handles duplicate email 11000", async () => {
        const userId = new mongoose.Types.ObjectId();
        const passwordHash = await bcrypt.hash("Password123", 10);

        User.findOne = (() => ({
            select: async () => ({
                _id: userId,
                name: "Nabin",
                email: "nabin@example.com",
                passwordHash,
                preferredLanguage: "en",
                tokenVersion: 2,
            }),
        })) as unknown as typeof User.findOne;

        const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                email: "nabin@example.com",
                password: "Password123",
            }),
        });
        assert.equal(loginRes.status, 200);
        const loginBody = (await loginRes.json()) as {
            success: boolean;
            token: string;
        };
        const decoded = jwt.verify(
            loginBody.token,
            process.env.JWT_SECRET!
        ) as jwt.JwtPayload;
        assert.equal(decoded.tokenVersion, 2);
        // 2h = 7200s
        assert.equal((decoded.exp ?? 0) - (decoded.iat ?? 0), 7200);

        User.findOne = (async () => null) as unknown as typeof User.findOne;
        User.create = (async () => {
            const err = new Error("E11000 duplicate key") as Error & {
                code: number;
                keyPattern: Record<string, number>;
            };
            err.code = 11000;
            err.keyPattern = { email: 1 };
            throw err;
        }) as unknown as typeof User.create;

        const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                name: "Nabin",
                email: "nabin@example.com",
                password: "Password123",
            }),
        });
        assert.equal(dupRes.status, 409);
    });

    it("updates profile, changes password in one save, and invalidates old + legacy JWTs", async () => {
        const userId = new mongoose.Types.ObjectId();
        let saveCount = 0;
        const fakeUser = {
            _id: userId,
            name: "Initial Name",
            email: "student@example.com",
            passwordHash: await bcrypt.hash("OldPassword123", 10),
            preferredLanguage: "en" as "en" | "ne",
            tokenVersion: 0,
            createdAt: new Date(),
            updatedAt: new Date(),
            save: async () => {
                saveCount += 1;
                fakeUser.updatedAt = new Date();
                return fakeUser;
            },
        };

        User.findById = ((id: string) => {
            const exists = id === userId.toString();
            const doc = exists ? fakeUser : null;
            return {
                select: async () => doc,
                then: (
                    resolve: (val: typeof doc) => unknown,
                    reject?: (err: unknown) => unknown
                ) => Promise.resolve(doc).then(resolve, reject),
            };
        }) as unknown as typeof User.findById;

        const legacyToken = jwt.sign(
            { userId: userId.toString() },
            process.env.JWT_SECRET!
        );

        // Legacy token without tokenVersion works when user.tokenVersion === 0
        const updateRes = await fetch(`${baseUrl}/api/users/me`, {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${legacyToken}`,
            },
            body: JSON.stringify({
                name: "Updated Student",
                preferredLanguage: "ne",
            }),
        });
        assert.equal(updateRes.status, 200);
        const updateBody = (await updateRes.json()) as {
            success: boolean;
            user: Record<string, unknown>;
        };
        assert.equal(updateBody.user.name, "Updated Student");
        assert.equal(updateBody.user.preferredLanguage, "ne");
        assert.equal("passwordHash" in updateBody.user, false);
        assert.equal("tokenVersion" in updateBody.user, false);

        // Wrong current password returns 400 and does not save
        const wrongPwRes = await fetch(`${baseUrl}/api/users/me/password`, {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${legacyToken}`,
            },
            body: JSON.stringify({
                currentPassword: "WrongPassword123",
                newPassword: "NewPassword123",
            }),
        });
        assert.equal(wrongPwRes.status, 400);
        assert.equal(fakeUser.tokenVersion, 0);

        const savesBeforePwChange = saveCount;

        // Valid password change updates passwordHash and increments tokenVersion in one save
        const changePwRes = await fetch(`${baseUrl}/api/users/me/password`, {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${legacyToken}`,
            },
            body: JSON.stringify({
                currentPassword: "OldPassword123",
                newPassword: "NewPassword123",
            }),
        });
        assert.equal(changePwRes.status, 200);
        assert.equal(saveCount, savesBeforePwChange + 1);
        assert.equal(fakeUser.tokenVersion, 1);
        assert.equal(
            await bcrypt.compare("NewPassword123", fakeUser.passwordHash),
            true
        );

        // Both legacy token and version-0 token are now rejected
        const oldVersionToken = jwt.sign(
            { userId: userId.toString(), tokenVersion: 0 },
            process.env.JWT_SECRET!
        );
        for (const staleToken of [legacyToken, oldVersionToken]) {
            const staleRes = await fetch(`${baseUrl}/api/auth/me`, {
                headers: { Authorization: `Bearer ${staleToken}` },
            });
            assert.equal(staleRes.status, 401);
        }

        // Token with updated tokenVersion=1 succeeds
        const freshToken = jwt.sign(
            { userId: userId.toString(), tokenVersion: 1 },
            process.env.JWT_SECRET!
        );
        const meRes = await fetch(`${baseUrl}/api/auth/me`, {
            headers: { Authorization: `Bearer ${freshToken}` },
        });
        assert.equal(meRes.status, 200);
    });
});
