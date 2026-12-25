import { useNavigate } from "react-router-dom";

import { useAuth } from "../../hooks/useAuth";

interface HeaderProps {
    onToggleSidebar: () => void;
}

function Header({ onToggleSidebar }: HeaderProps) {
    const { user, logout } = useAuth();
    const navigate = useNavigate();

    const handleLogout = () => {
        logout();
        navigate("/login", { replace: true });
    };

    return (
        <header className="dashboard-header">
            <div className="header-title-wrap">
                <button
                    type="button"
                    className="mobile-menu-btn"
                    onClick={onToggleSidebar}
                    aria-label="Open navigation menu"
                >
                    ☰
                </button>
                <div>
                    <h2>Study Dashboard</h2>
                    <p>
                        Manage your workspaces, PDF notes, and cited AI chats.
                    </p>
                </div>
            </div>

            <div className="header-profile">
                {user && (
                    <div className="header-user-pill">
                        <span className="header-user-name">{user.name}</span>
                        <span className="header-lang-badge">
                            {user.preferredLanguage.toUpperCase()}
                        </span>
                    </div>
                )}
                <button
                    type="button"
                    className="logout-button"
                    onClick={handleLogout}
                >
                    Logout
                </button>
            </div>
        </header>
    );
}

export default Header;
