import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../hooks/useAuth";
import { authService } from "../services/auth.service";
import "./Login.css";

interface LoginLocationState {
    from?: string;
    notice?: string;
}

function Login() {
    const navigate = useNavigate();
    const location = useLocation();
    const { isAuthenticated, isLoading: authLoading, setAuthenticatedSession } =
        useAuth();

    const locationState = (location.state as LoginLocationState | null) ?? null;

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    if (!authLoading && isAuthenticated) {
        return <Navigate to="/dashboard" replace />;
    }

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();

        const trimmedEmail = email.trim();
        if (!trimmedEmail || !password) {
            setError("Please enter both your email address and password.");
            return;
        }

        setError("");
        setLoading(true);

        try {
            const data = await authService.login({
                email: trimmedEmail,
                password,
            });
            setAuthenticatedSession(data.token, data.user);

            const redirectPath =
                locationState?.from &&
                locationState.from.startsWith("/dashboard")
                    ? locationState.from
                    : "/dashboard";
            navigate(redirectPath, { replace: true });
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Unable to sign in. Please check your credentials."
            );
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="login-container">
            <div className="login-card">
                <div className="login-brand">
                    <h1>Swaola</h1>
                    <p>Your personal AI study companion</p>
                </div>

                <div className="login-heading">
                    <h2>Welcome back!</h2>
                    <p>Sign in to continue your learning journey.</p>
                </div>

                {locationState?.notice && (
                    <p
                        style={{
                            color: "#047857",
                            backgroundColor: "#ecfdf5",
                            border: "1px solid #a7f3d0",
                            borderRadius: "8px",
                            padding: "10px 12px",
                            fontSize: "13px",
                            marginBottom: "14px",
                        }}
                    >
                        {locationState.notice}
                    </p>
                )}

                <form onSubmit={handleSubmit}>
                    <div className="form-group">
                        <label htmlFor="email">Email address</label>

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

                        <div className="password-wrapper">
                            <input
                                id="password"
                                type={showPassword ? "text" : "password"}
                                placeholder="Enter your password"
                                value={password}
                                onChange={(event) =>
                                    setPassword(event.target.value)
                                }
                                autoComplete="current-password"
                                required
                            />

                            <button
                                type="button"
                                className="toggle-password"
                                onClick={() => setShowPassword(!showPassword)}
                            >
                                {showPassword ? "Hide" : "Show"}
                            </button>
                        </div>
                    </div>

                    {error && (
                        <p
                            style={{
                                color: "#dc2626",
                                fontSize: "14px",
                                marginBottom: "12px",
                            }}
                        >
                            {error}
                        </p>
                    )}

                    <button
                        type="submit"
                        className="login-button"
                        disabled={loading}
                    >
                        {loading ? "Signing in..." : "Sign In"}
                    </button>
                </form>

                <p className="register-link">
                    Don&apos;t have an account?{" "}
                    <Link to="/register">Create an account</Link>
                </p>
            </div>
        </div>
    );
}

export default Login;
