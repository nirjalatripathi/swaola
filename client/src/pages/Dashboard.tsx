
import { useNavigate } from "react-router-dom";

import Sidebar from "../components/dashboard/Sidebar";
import Header from "../components/dashboard/Header";
import DashboardHome from "./dashboard/DashboardHome";
import "./dashboard/Dashboard.css";

function Dashboard() {
    const navigate = useNavigate();

    const handleLogout = () => {
        localStorage.removeItem("token");
        navigate("/login", { replace: true });
    };

    return (
        <div className="dashboard-layout">

            <Sidebar />

            <main className="dashboard-main">

                <Header />

                <DashboardHome />

                <button
                    className="logout-button"
                    onClick={handleLogout}
                >
                    Logout
                </button>

            </main>

        </div>
    );
}

export default Dashboard;