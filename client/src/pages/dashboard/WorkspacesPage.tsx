import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";

import { workspaceService } from "../../services/workspace.service";
import type { PaginationMeta, Workspace } from "../../types/api";

function WorkspacesPage() {
    const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
    const [pagination, setPagination] = useState<PaginationMeta>({
        page: 1,
        limit: 9,
        total: 0,
        totalPages: 1,
    });
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const [name, setName] = useState("");
    const [description, setDescription] = useState("");
    const [creating, setCreating] = useState(false);

    const [editingId, setEditingId] = useState<string | null>(null);
    const [editName, setEditName] = useState("");
    const [editDescription, setEditDescription] = useState("");
    const [savingEdit, setSavingEdit] = useState(false);

    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);

    const loadWorkspaces = useCallback(async () => {
        setLoading(true);
        try {
            const res = await workspaceService.list(page, 9);
            setWorkspaces(res.workspaces);
            setPagination(res.pagination);
            setError("");
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to load workspaces."
            );
        } finally {
            setLoading(false);
        }
    }, [page]);

    useEffect(() => {
        const controller = new AbortController();

        workspaceService
            .list(page, 9, controller.signal)
            .then((res) => {
                setWorkspaces(res.workspaces);
                setPagination(res.pagination);
                setError("");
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
    }, [page]);

    const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setError("");
        setNotice("");

        const trimmedName = name.trim();
        if (trimmedName.length < 2 || trimmedName.length > 80) {
            setError("Workspace name must be between 2 and 80 characters.");
            return;
        }

        setCreating(true);
        try {
            const res = await workspaceService.create({
                name: trimmedName,
                description: description.trim() || undefined,
            });
            setName("");
            setDescription("");
            setNotice(`Workspace "${res.workspace.name}" created.`);
            setPage(1);
            await loadWorkspaces();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to create workspace."
            );
        } finally {
            setCreating(false);
        }
    };

    const startEdit = (ws: Workspace) => {
        setEditingId(ws.id);
        setEditName(ws.name);
        setEditDescription(ws.description ?? "");
        setConfirmDeleteId(null);
    };

    const handleSaveEdit = async (workspaceId: string) => {
        const trimmedName = editName.trim();
        if (trimmedName.length < 2 || trimmedName.length > 80) {
            setError("Workspace name must be between 2 and 80 characters.");
            return;
        }

        setSavingEdit(true);
        setError("");
        setNotice("");

        try {
            const res = await workspaceService.update(workspaceId, {
                name: trimmedName,
                description: editDescription.trim(),
            });
            setEditingId(null);
            setNotice(`Updated workspace "${res.workspace.name}".`);
            await loadWorkspaces();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to update workspace."
            );
        } finally {
            setSavingEdit(false);
        }
    };

    const handleDelete = async (workspaceId: string) => {
        setDeletingId(workspaceId);
        setError("");
        setNotice("");

        try {
            await workspaceService.remove(workspaceId);
            setConfirmDeleteId(null);
            setNotice("Workspace deleted.");
            await loadWorkspaces();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to delete workspace."
            );
        } finally {
            setDeletingId(null);
        }
    };

    return (
        <div className="page-stack">
            <section className="panel-card">
                <h4>Create Study Workspace</h4>
                <p className="panel-subtitle">
                    Group related PDF notes and textbooks into a dedicated AI
                    study space.
                </p>

                <form className="inline-form-grid" onSubmit={handleCreate}>
                    <div className="field-group">
                        <label htmlFor="workspace-name">Workspace Name</label>
                        <input
                            id="workspace-name"
                            type="text"
                            placeholder="e.g., Operating Systems, Biology 101"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            minLength={2}
                            maxLength={80}
                            required
                        />
                    </div>

                    <div className="field-group">
                        <label htmlFor="workspace-desc">
                            Description (optional)
                        </label>
                        <input
                            id="workspace-desc"
                            type="text"
                            placeholder="Exam prep notes and past questions"
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            maxLength={500}
                        />
                    </div>

                    <div className="form-action-cell">
                        <button
                            type="submit"
                            className="primary-btn"
                            disabled={creating}
                        >
                            {creating ? "Creating..." : "Create Workspace"}
                        </button>
                    </div>
                </form>
            </section>

            {error && <div className="alert-banner alert-error">{error}</div>}
            {notice && (
                <div className="alert-banner alert-success">{notice}</div>
            )}

            <section className="panel-card">
                <div className="panel-title-row">
                    <h4>Your Workspaces ({pagination.total})</h4>
                </div>

                {loading ? (
                    <p className="muted-text">Loading workspaces...</p>
                ) : workspaces.length === 0 ? (
                    <div className="empty-box">
                        <p>
                            No workspaces yet. Create your first workspace above
                            to start uploading PDFs.
                        </p>
                    </div>
                ) : (
                    <div className="workspace-grid">
                        {workspaces.map((ws) => (
                            <article key={ws.id} className="workspace-card">
                                {editingId === ws.id ? (
                                    <div className="stacked-form">
                                        <div className="field-group">
                                            <label
                                                htmlFor={`edit-name-${ws.id}`}
                                            >
                                                Name
                                            </label>
                                            <input
                                                id={`edit-name-${ws.id}`}
                                                type="text"
                                                value={editName}
                                                onChange={(e) =>
                                                    setEditName(e.target.value)
                                                }
                                                minLength={2}
                                                maxLength={80}
                                            />
                                        </div>
                                        <div className="field-group">
                                            <label
                                                htmlFor={`edit-desc-${ws.id}`}
                                            >
                                                Description
                                            </label>
                                            <input
                                                id={`edit-desc-${ws.id}`}
                                                type="text"
                                                value={editDescription}
                                                onChange={(e) =>
                                                    setEditDescription(
                                                        e.target.value
                                                    )
                                                }
                                                maxLength={500}
                                            />
                                        </div>
                                        <div className="card-actions">
                                            <button
                                                type="button"
                                                className="primary-btn small-btn"
                                                disabled={savingEdit}
                                                onClick={() =>
                                                    void handleSaveEdit(ws.id)
                                                }
                                            >
                                                {savingEdit
                                                    ? "Saving..."
                                                    : "Save"}
                                            </button>
                                            <button
                                                type="button"
                                                className="secondary-btn small-btn"
                                                disabled={savingEdit}
                                                onClick={() =>
                                                    setEditingId(null)
                                                }
                                            >
                                                Cancel
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                        <div>
                                            <h5>{ws.name}</h5>
                                            <p className="muted-text">
                                                {ws.description ||
                                                    "No description added."}
                                            </p>
                                        </div>

                                        <p className="card-meta-date">
                                            Updated{" "}
                                            {new Date(
                                                ws.updatedAt
                                            ).toLocaleDateString()}
                                        </p>

                                        <div className="card-actions">
                                            <Link
                                                to={`/dashboard/workspaces/${ws.id}`}
                                                className="primary-btn small-btn"
                                            >
                                                Open Workspace
                                            </Link>
                                            <button
                                                type="button"
                                                className="secondary-btn small-btn"
                                                onClick={() => startEdit(ws)}
                                            >
                                                Edit
                                            </button>
                                            {confirmDeleteId === ws.id ? (
                                                <div className="confirm-group">
                                                    <button
                                                        type="button"
                                                        className="danger-btn small-btn"
                                                        disabled={
                                                            deletingId === ws.id
                                                        }
                                                        onClick={() =>
                                                            void handleDelete(
                                                                ws.id
                                                            )
                                                        }
                                                    >
                                                        {deletingId === ws.id
                                                            ? "Deleting..."
                                                            : "Confirm"}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="secondary-btn small-btn"
                                                        onClick={() =>
                                                            setConfirmDeleteId(
                                                                null
                                                            )
                                                        }
                                                    >
                                                        Cancel
                                                    </button>
                                                </div>
                                            ) : (
                                                <button
                                                    type="button"
                                                    className="danger-outline-btn small-btn"
                                                    onClick={() =>
                                                        setConfirmDeleteId(
                                                            ws.id
                                                        )
                                                    }
                                                >
                                                    Delete
                                                </button>
                                            )}
                                        </div>
                                    </>
                                )}
                            </article>
                        ))}
                    </div>
                )}

                {pagination.totalPages > 1 && (
                    <div className="pagination-bar">
                        <button
                            type="button"
                            className="secondary-btn small-btn"
                            disabled={page <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                        >
                            Previous
                        </button>
                        <span className="muted-text">
                            Page {pagination.page} of {pagination.totalPages}
                        </span>
                        <button
                            type="button"
                            className="secondary-btn small-btn"
                            disabled={page >= pagination.totalPages}
                            onClick={() =>
                                setPage((p) =>
                                    Math.min(pagination.totalPages, p + 1)
                                )
                            }
                        >
                            Next
                        </button>
                    </div>
                )}
            </section>
        </div>
    );
}

export default WorkspacesPage;
