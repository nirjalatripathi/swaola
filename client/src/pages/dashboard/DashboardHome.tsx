import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "../../hooks/useAuth";
import { chatService } from "../../services/chat.service";
import { workspaceService } from "../../services/workspace.service";
import type { Conversation, Workspace } from "../../types/api";

function DashboardHome() {
    const { user } = useAuth();
    const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
    const [workspaceTotal, setWorkspaceTotal] = useState(0);
    const [conversations, setConversations] = useState<Conversation[]>([]);
    const [conversationTotal, setConversationTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        const controller = new AbortController();

        Promise.all([
            workspaceService.list(1, 5, controller.signal),
            chatService.listConversations(1, 5, undefined, controller.signal),
        ])
            .then(([wsRes, convRes]) => {
                setWorkspaces(wsRes.workspaces);
                setWorkspaceTotal(wsRes.pagination.total);
                setConversations(convRes.conversations);
                setConversationTotal(convRes.pagination.total);
            })
            .catch((err: unknown) => {
                if (err instanceof DOMException && err.name === "AbortError") {
                    return;
                }
                setError(
                    err instanceof Error
                        ? err.message
                        : "Failed to load dashboard overview."
                );
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            });

        return () => {
            controller.abort();
        };
    }, []);

    const workspaceNameById = new Map(
        workspaces.map((ws) => [ws.id, ws.name])
    );

    return (
        <div className="dashboard-home">
            <section className="welcome-card">
                <div className="welcome-row">
                    <div>
                        <h3>
                            Welcome back
                            {user?.name ? `, ${user.name}` : ""}!
                        </h3>
                        <p>
                            Organize subjects into workspaces, upload your PDF
                            study materials, and ask grounded questions with
                            page citations.
                        </p>
                    </div>
                    <div className="welcome-actions">
                        <Link
                            to="/dashboard/workspaces"
                            className="primary-btn"
                        >
                            Manage Workspaces
                        </Link>
                        <Link
                            to="/dashboard/documents"
                            className="secondary-btn"
                        >
                            Upload PDFs
                        </Link>
                    </div>
                </div>
            </section>

            {error && <div className="alert-banner alert-error">{error}</div>}

            <section className="dashboard-cards">
                <div className="card">
                    <h4>Study Workspaces</h4>
                    <p className="card-metric">
                        {loading ? "..." : workspaceTotal}
                    </p>
                    <p className="card-caption">
                        Organize PDFs by course, exam, or topic.
                    </p>
                </div>

                <div className="card">
                    <h4>Saved Conversations</h4>
                    <p className="card-metric">
                        {loading ? "..." : conversationTotal}
                    </p>
                    <p className="card-caption">
                        Resume any earlier study thread anytime.
                    </p>
                </div>

                <div className="card">
                    <h4>Study Language</h4>
                    <p className="card-metric">
                        {user?.preferredLanguage === "ne"
                            ? "Nepali (ne)"
                            : "English (en)"}
                    </p>
                    <p className="card-caption">
                        Change language preferences in Settings.
                    </p>
                </div>
            </section>

            <div className="overview-grid">
                <section className="panel-card">
                    <div className="panel-title-row">
                        <h4>Recent Workspaces</h4>
                        <Link to="/dashboard/workspaces" className="text-link">
                            View all →
                        </Link>
                    </div>

                    {loading ? (
                        <p className="muted-text">Loading workspaces...</p>
                    ) : workspaces.length === 0 ? (
                        <div className="empty-box">
                            <p>You haven&apos;t created any workspaces yet.</p>
                            <Link
                                to="/dashboard/workspaces"
                                className="primary-btn"
                            >
                                Create First Workspace
                            </Link>
                        </div>
                    ) : (
                        <ul className="compact-list">
                            {workspaces.map((ws) => (
                                <li key={ws.id} className="compact-list-item">
                                    <div>
                                        <strong>{ws.name}</strong>
                                        <p className="muted-text">
                                            {ws.description ||
                                                "No description added."}
                                        </p>
                                    </div>
                                    <Link
                                        to={`/dashboard/workspaces/${ws.id}`}
                                        className="secondary-btn small-btn"
                                    >
                                        Open
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                <section className="panel-card">
                    <div className="panel-title-row">
                        <h4>Recent Conversations</h4>
                        <Link to="/dashboard/history" className="text-link">
                            View all →
                        </Link>
                    </div>

                    {loading ? (
                        <p className="muted-text">Loading conversations...</p>
                    ) : conversations.length === 0 ? (
                        <div className="empty-box">
                            <p>
                                No AI conversations yet. Open a workspace and
                                ask a question about your PDFs.
                            </p>
                        </div>
                    ) : (
                        <ul className="compact-list">
                            {conversations.map((conv) => (
                                <li
                                    key={conv.id}
                                    className="compact-list-item"
                                >
                                    <div>
                                        <strong>{conv.title}</strong>
                                        <p className="muted-text">
                                            {workspaceNameById.get(
                                                conv.workspaceId
                                            ) ?? "Workspace"}{" "}
                                            ·{" "}
                                            {new Date(
                                                conv.updatedAt
                                            ).toLocaleDateString()}
                                        </p>
                                    </div>
                                    <Link
                                        to={`/dashboard/workspaces/${conv.workspaceId}?conversationId=${conv.id}`}
                                        className="secondary-btn small-btn"
                                    >
                                        Continue
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </div>
        </div>
    );
}

export default DashboardHome;
