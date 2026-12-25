import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import DocumentManager from "../../components/documents/DocumentManager";
import { workspaceService } from "../../services/workspace.service";
import type { Workspace } from "../../types/api";

function DocumentsPage() {
    const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
    const [selectedWorkspaceId, setSelectedWorkspaceId] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        const controller = new AbortController();

        workspaceService
            .list(1, 50, controller.signal)
            .then((res) => {
                setWorkspaces(res.workspaces);
                if (res.workspaces.length > 0) {
                    setSelectedWorkspaceId(res.workspaces[0].id);
                }
            })
            .catch((err: unknown) => {
                if (err instanceof DOMException && err.name === "AbortError") {
                    return;
                }
                setError(
                    err instanceof Error
                        ? err.message
                        : "Failed to load workspaces."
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

    return (
        <div className="page-stack">
            <section className="section-header-card">
                <div>
                    <h3>My Documents</h3>
                    <p>
                        Choose a workspace to upload PDFs, monitor processing
                        status, or inspect extracted chunks.
                    </p>
                </div>

                {workspaces.length > 0 && (
                    <div className="inline-controls">
                        <label
                            htmlFor="doc-workspace-select"
                            className="sr-only"
                        >
                            Select workspace
                        </label>
                        <select
                            id="doc-workspace-select"
                            value={selectedWorkspaceId}
                            onChange={(e) =>
                                setSelectedWorkspaceId(e.target.value)
                            }
                        >
                            {workspaces.map((ws) => (
                                <option key={ws.id} value={ws.id}>
                                    {ws.name}
                                </option>
                            ))}
                        </select>
                        {selectedWorkspaceId && (
                            <Link
                                to={`/dashboard/workspaces/${selectedWorkspaceId}`}
                                className="primary-btn small-btn"
                            >
                                Open Workspace Chat
                            </Link>
                        )}
                    </div>
                )}
            </section>

            {error && <div className="alert-banner alert-error">{error}</div>}

            {loading ? (
                <section className="panel-card">
                    <p className="muted-text">Loading your workspaces...</p>
                </section>
            ) : workspaces.length === 0 ? (
                <section className="panel-card">
                    <div className="empty-box">
                        <p>
                            Create a workspace first before uploading PDF
                            documents.
                        </p>
                        <Link
                            to="/dashboard/workspaces"
                            className="primary-btn"
                        >
                            Go to Workspaces
                        </Link>
                    </div>
                </section>
            ) : selectedWorkspaceId ? (
                <DocumentManager workspaceId={selectedWorkspaceId} />
            ) : null}
        </div>
    );
}

export default DocumentsPage;
