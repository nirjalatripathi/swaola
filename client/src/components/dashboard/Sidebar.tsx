
import { NavLink } from "react-router-dom";

function Sidebar() {
    return (
        <aside className="sidebar">
            <div className="sidebar-logo">
                <h2>Swaola</h2>
                <p>AI Study Companion</p>
            </div>

            <nav className="sidebar-nav">
                <NavLink to="/dashboard">
                    Dashboard
                </NavLink>

                <NavLink to="/dashboard/documents">
                    My Documents
                </NavLink>

                <NavLink to="/dashboard/workspaces">
                    Workspaces
                </NavLink>

                <NavLink to="/dashboard/history">
                    Chat History
                </NavLink>
            </nav>

            <div className="sidebar-bottom">
                <NavLink to="/dashboard/settings">
                    Settings
                </NavLink>
            </div>
        </aside>
    );
}

export default Sidebar;