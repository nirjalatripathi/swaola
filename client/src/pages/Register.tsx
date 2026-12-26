import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";

import { useAuth } from "../hooks/useAuth";
import { authService } from "../services/auth.service";
import type { PreferredLanguage } from "../types/api";
import "./Register.css";

function Register() {
    const navigate = useNavigate();
    const { isAuthenticated, isLoading: authLoading } = useAuth();
    const redirectTimerRef = useRef<number | null>(null);

    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [preferredLanguage, setPreferredLanguage] =
        useState<PreferredLanguage>("en");

    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        return () => {
            if (redirectTimerRef.current !== null) {
                window.clearTimeout(redirectTimerRef.current);
            }
        };
    }, []);

    if (!authLoading && isAuthenticated) {
        return <Navigate to="/dashboard" replace />;
    }

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();

        const trimmedName = name.trim();
        const trimmedEmail = email.trim();

        if (trimmedName.length < 2 || trimmedName.length > 50) {
            setError("Full name must be between 2 and 50 characters.");
            return;
        }

        if (password.length < 8 || password.length > 128) {
            setError("Password must be between 8 and 128 characters.");
            return;
        }

        setError("");
        setSuccess("");
        setLoading(true);

        try {
            await authService.register({
                name: trimmedName,
                email: trimmedEmail,
                password,
                preferredLanguage,
            });

            setSuccess("Account created successfully! Redirecting to login...");

            redirectTimerRef.current = window.setTimeout(() => {
                navigate("/login", {
                    replace: true,
                    state: {
                        notice: "Account created! Sign in to access your study workspaces.",
                    },
                });
            }, 1200);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Unable to create account. Please try again."
            );
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="register-container">
            <div className="register-card">
                <h1>Create Your Swaola Account</h1>
                <p>Start your learning journey with Swaola.</p>

                <form onSubmit={handleSubmit}>
                    <div className="form-group">
                        <label htmlFor="name">Full Name</label>
                        <input
                            id="name"
                            type="text"
                            placeholder="Enter your full name"
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            minLength={2}
                            maxLength={50}
                            autoComplete="name"
                            required
                        />
                    </div>

                    <div className="form-group">
                        <label htmlFor="email">Email Address</label>
                        <input
                            id="email"
                            type="email"
                            placeholder="Enter your email"
                            value={email}
                            onChange={(event) => setEmail(event.target.value)}
                            autoComplete="email"
                            required
                        />
                    </div>

                    <div className="form-group">
                        <label htmlFor="password">Password</label>
                        <input
                            id="password"
                            type="password"
                            placeholder="Create a password"
                            value={password}
                            onChange={(event) =>
                                setPassword(event.target.value)
                            }
                            minLength={8}
                            maxLength={128}
                            autoComplete="new-password"
                            required
                        />
                        <small>
                            Password must contain at least 8 characters.
                        </small>
                    </div>

                    <div className="form-group">
                        <label htmlFor="language">Preferred Language</label>
                        <select
                            id="language"
                            value={preferredLanguage}
                            onChange={(event) =>
                                setPreferredLanguage(
                                    event.target.value as PreferredLanguage
                                )
                            }
                        >
                            <option value="en">English</option>
                            <option value="ne">Nepali</option>
                        </select>
                    </div>

                    {error && (
                        <p style={{ color: "#dc2626", fontSize: "14px" }}>
                            {error}
                        </p>
                    )}

                    {success && (
                        <p style={{ color: "#059669", fontSize: "14px" }}>
                            {success}
                        </p>
                    )}

                    <button type="submit" disabled={loading}>
                        {loading ? "Creating Account..." : "Create Account"}
                    </button>
                </form>

                <p>
                    Already have an account? <Link to="/login">Sign In</Link>
                </p>
            </div>
        </div>
    );
}

export default Register;
