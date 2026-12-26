import { Navigate, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "../hooks/useAuth";

function ProtectedRoute() {
    const { isAuthenticated, isLoading } = useAuth();
    const location = useLocation();

    if (isLoading) {
        return (
            <div className="auth-loading-screen" role="status">
                <div className="auth-loading-card">
                    <div className="spinner" aria-hidden="true" />
                    <p>Verifying your Swaola session...</p>
                </div>
            </div>
        );
    }

    return isAuthenticated ? (
        <Outlet />
    ) : (
        <Navigate to="/login" state={{ from: location.pathname }} replace />
    );
}

export default ProtectedRoute;
