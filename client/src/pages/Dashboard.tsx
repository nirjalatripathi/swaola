import { useState } from "react";
import { Outlet } from "react-router-dom";

import Header from "../components/dashboard/Header";
import Sidebar from "../components/dashboard/Sidebar";
import "./dashboard/Dashboard.css";

function Dashboard() {
    const [sidebarOpen, setSidebarOpen] = useState(false);

    return (
        <div className="dashboard-layout">
            {sidebarOpen && (
                <button
                    type="button"
                    className="sidebar-backdrop"
                    aria-label="Close navigation menu"
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            <Sidebar
                isOpen={sidebarOpen}
                onClose={() => setSidebarOpen(false)}
            />

            <main className="dashboard-main">
                <Header
                    onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
                />
                <div className="dashboard-content">
                    <Outlet />
                </div>
            </main>
        </div>
    );
}

export default Dashboard;
