
import { Routes, Route, Navigate } from "react-router-dom";

import Login from "./pages/Login";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard";
import DashboardHome from "./pages/dashboard/DashboardHome";
import WorkspacesPage from "./pages/dashboard/WorkspacesPage";
import WorkspaceDetailPage from "./pages/dashboard/WorkspaceDetailPage";
import DocumentsPage from "./pages/dashboard/DocumentsPage";
import ChatHistoryPage from "./pages/dashboard/ChatHistoryPage";
import SettingsPage from "./pages/dashboard/SettingsPage";
import ProtectedRoute from "./components/ProtectedRoute";

function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />

      <Route path="/login" element={<Login />} />

      <Route path="/register" element={<Register />} />

      <Route element={<ProtectedRoute />}>
        <Route path="/dashboard" element={<Dashboard />}>
          <Route index element={<DashboardHome />} />
          <Route path="workspaces" element={<WorkspacesPage />} />
          <Route
            path="workspaces/:workspaceId"
            element={<WorkspaceDetailPage />}
          />
          <Route path="documents" element={<DocumentsPage />} />
          <Route path="history" element={<ChatHistoryPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export default App;