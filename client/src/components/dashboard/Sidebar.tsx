import { NavLink } from "react-router-dom";

interface SidebarProps {
    isOpen: boolean;
    onClose: () => void;
}

function Sidebar({ isOpen, onClose }: SidebarProps) {
    return (
        <aside className={`sidebar${isOpen ? " sidebar-open" : ""}`}>
            <div className="sidebar-top-row">
                <div className="sidebar-logo">
                    <h2>Swaola</h2>
                    <p>AI Study Companion</p>
                </div>
                <button
                    type="button"
                    className="sidebar-close-btn"
                    onClick={onClose}
                    aria-label="Close navigation menu"
                >
                    ×
                </button>
            </div>

            <nav className="sidebar-nav" aria-label="Main navigation">
                <NavLink to="/dashboard" end onClick={onClose}>
                    Dashboard
                </NavLink>
                <NavLink to="/dashboard/workspaces" onClick={onClose}>
                    Workspaces
                </NavLink>
                <NavLink to="/dashboard/documents" onClick={onClose}>
                    My Documents
                </NavLink>
                <NavLink to="/dashboard/history" onClick={onClose}>
                    Chat History
                </NavLink>
            </nav>

            <div className="sidebar-bottom">
                <NavLink to="/dashboard/settings" onClick={onClose}>
                    Settings
                </NavLink>
            </div>
        </aside>
    );
}

export default Sidebar;
