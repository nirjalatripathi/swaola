import { createContext } from "react";

import type { User } from "../types/api";

export interface AuthContextValue {
    user: User | null;
    isAuthenticated: boolean;
    isLoading: boolean;
    setAuthenticatedSession: (token: string, user: User) => void;
    updateUser: (user: User) => void;
    refreshUser: () => Promise<User | null>;
    logout: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
