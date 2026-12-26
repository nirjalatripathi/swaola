import { useCallback, useEffect, useState, type ReactNode } from "react";

import {
    clearAuthToken,
    getAuthToken,
    setAuthToken,
    setUnauthorizedListener,
} from "../services/apiClient";
import { authService } from "../services/auth.service";
import type { User } from "../types/api";
import { AuthContext } from "./authContext";

interface AuthProviderProps {
    children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
    const [user, setUser] = useState<User | null>(null);
    const [isLoading, setIsLoading] = useState<boolean>(() =>
        Boolean(getAuthToken())
    );

    const logout = useCallback(() => {
        clearAuthToken();
        setUser(null);
        setIsLoading(false);
    }, []);

    const setAuthenticatedSession = useCallback(
        (token: string, nextUser: User) => {
            setAuthToken(token);
            setUser(nextUser);
            setIsLoading(false);
        },
        []
    );

    const updateUser = useCallback((nextUser: User) => {
        setUser(nextUser);
    }, []);

    const refreshUser = useCallback(async (): Promise<User | null> => {
        if (!getAuthToken()) {
            setUser(null);
            setIsLoading(false);
            return null;
        }

        try {
            const response = await authService.getMe();
            setUser(response.user);
            return response.user;
        } catch {
            clearAuthToken();
            setUser(null);
            return null;
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        setUnauthorizedListener(() => {
            setUser(null);
            setIsLoading(false);
        });

        return () => {
            setUnauthorizedListener(null);
        };
    }, []);

    useEffect(() => {
        const token = getAuthToken();
        if (!token) {
            return;
        }

        const controller = new AbortController();

        authService
            .getMe(controller.signal)
            .then((response) => {
                setUser(response.user);
            })
            .catch((error: unknown) => {
                if (
                    error instanceof DOMException &&
                    error.name === "AbortError"
                ) {
                    return;
                }
                clearAuthToken();
                setUser(null);
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setIsLoading(false);
                }
            });

        return () => {
            controller.abort();
        };
    }, []);

    return (
        <AuthContext.Provider
            value={{
                user,
                isAuthenticated: Boolean(user),
                isLoading,
                setAuthenticatedSession,
                updateUser,
                refreshUser,
                logout,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}
