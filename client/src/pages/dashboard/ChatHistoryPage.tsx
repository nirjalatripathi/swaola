import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import DocumentChunksModal from "../../components/documents/DocumentChunksModal";
import { chatService } from "../../services/chat.service";
import { workspaceService } from "../../services/workspace.service";
import type {
    ChatMessage,
    Citation,
    Conversation,
    PaginationMeta,
    Workspace,
} from "../../types/api";

function ChatHistoryPage() {
    const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
    const [workspaceFilter, setWorkspaceFilter] = useState("");

    const [conversations, setConversations] = useState<Conversation[]>([]);
    const [pagination, setPagination] = useState<PaginationMeta>({
        page: 1,
        limit: 12,
        total: 0,
        totalPages: 1,
    });
    const [page, setPage] = useState(1);
    const [loadingList, setLoadingList] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const [selectedConv, setSelectedConv] = useState<Conversation | null>(null);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [loadingMessages, setLoadingMessages] = useState(false);

    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [citationModal, setCitationModal] = useState<{
        documentId: string;
        documentName: string;
        pageNumber: number;
    } | null>(null);

    useEffect(() => {
        const controller = new AbortController();

        workspaceService
            .list(1, 50, controller.signal)
            .then((res) => setWorkspaces(res.workspaces))
            .catch(() => {
                // Workspace labels fall back gracefully if unavailable.
            });

        return () => {
            controller.abort();
        };
    }, []);

    const loadConversations = useCallback(async () => {
        setLoadingList(true);
        try {
            const res = await chatService.listConversations(
                page,
                12,
                workspaceFilter || undefined
            );
            setConversations(res.conversations);
            setPagination(res.pagination);
            setError("");
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to load conversation history."
            );
        } finally {
            setLoadingList(false);
        }
    }, [page, workspaceFilter]);

    useEffect(() => {
        const controller = new AbortController();

        chatService
            .listConversations(
                page,
                12,
                workspaceFilter || undefined,
                controller.signal
            )
            .then((res) => {
                setConversations(res.conversations);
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
                        : "Failed to load conversation history."
                );
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setLoadingList(false);
                }
            });

        return () => {
            controller.abort();
        };
    }, [page, workspaceFilter]);

    const handleInspectConversation = async (conv: Conversation) => {
        setSelectedConv(conv);
        setLoadingMessages(true);
        setError("");

        try {
            const res = await chatService.getConversation(conv.id, 1, 50);
            setSelectedConv(res.conversation);
            setMessages(res.messages);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to load conversation messages."
            );
        } finally {
            setLoadingMessages(false);
        }
    };

    const handleDeleteConversation = async (conversationId: string) => {
        setDeletingId(conversationId);
        setError("");
        setNotice("");

        try {
            await chatService.deleteConversation(conversationId);
            setConfirmDeleteId(null);
            if (selectedConv?.id === conversationId) {
                setSelectedConv(null);
                setMessages([]);
            }
            setNotice("Conversation deleted.");
            await loadConversations();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to delete conversation."
            );
        } finally {
            setDeletingId(null);
        }
    };

    const handleOpenCitation = (citation: Citation) => {
        setCitationModal({
            documentId: citation.documentId,
            documentName: citation.documentName,
            pageNumber: citation.pageNumber,
        });
    };

    const workspaceNameById = new Map(
        workspaces.map((ws) => [ws.id, ws.name])
    );

    return (
        <div className="page-stack">
            <section className="section-header-card">
                <div>
                    <h3>Chat History</h3>
                    <p>
                        Review saved study conversations, inspect cited pages,
                        or pick up where you left off.
                    </p>
                </div>

                <div className="inline-controls">
                    <label htmlFor="history-workspace-filter" className="sr-only">
                        Filter conversations by workspace
                    </label>
                    <select
                        id="history-workspace-filter"
                        value={workspaceFilter}
                        onChange={(e) => {
                            setWorkspaceFilter(e.target.value);
                            setPage(1);
                            setLoadingList(true);
                        }}
                    >
                        <option value="">All Workspaces</option>
                        {workspaces.map((ws) => (
                            <option key={ws.id} value={ws.id}>
                                {ws.name}
                            </option>
                        ))}
                    </select>
                </div>
            </section>

            {error && <div className="alert-banner alert-error">{error}</div>}
            {notice && (
                <div className="alert-banner alert-success">{notice}</div>
            )}

            <div className="history-grid">
                <section className="panel-card">
                    <div className="panel-title-row">
                        <h4>Conversations ({pagination.total})</h4>
                    </div>

                    {loadingList ? (
                        <p className="muted-text">Loading conversations...</p>
                    ) : conversations.length === 0 ? (
                        <div className="empty-box">
                            <p>
                                No saved conversations found. Open a workspace
                                and ask a question about your PDFs.
                            </p>
                            <Link
                                to="/dashboard/workspaces"
                                className="primary-btn"
                            >
                                Go to Workspaces
                            </Link>
                        </div>
                    ) : (
                        <div className="history-list">
                            {conversations.map((conv) => (
                                <div
                                    key={conv.id}
                                    className={`history-item${
                                        selectedConv?.id === conv.id
                                            ? " history-item-active"
                                            : ""
                                    }`}
                                >
                                    <button
                                        type="button"
                                        className="history-select-btn"
                                        onClick={() =>
                                            void handleInspectConversation(conv)
                                        }
                                    >
                                        <strong>{conv.title}</strong>
                                        <span className="muted-text">
                                            {workspaceNameById.get(
                                                conv.workspaceId
                                            ) ?? "Workspace"}{" "}
                                            ·{" "}
                                            {new Date(
                                                conv.updatedAt
                                            ).toLocaleString()}
                                        </span>
                                    </button>

                                    <div className="history-item-actions">
                                        <Link
                                            to={`/dashboard/workspaces/${conv.workspaceId}?conversationId=${conv.id}`}
                                            className="secondary-btn small-btn"
                                        >
                                            Continue
                                        </Link>

                                        {confirmDeleteId === conv.id ? (
                                            <div className="confirm-group">
                                                <button
                                                    type="button"
                                                    className="danger-btn small-btn"
                                                    disabled={
                                                        deletingId === conv.id
                                                    }
                                                    onClick={() =>
                                                        void handleDeleteConversation(
                                                            conv.id
                                                        )
                                                    }
                                                >
                                                    {deletingId === conv.id
                                                        ? "Deleting..."
                                                        : "Confirm"}
                                                </button>
                                                <button
                                                    type="button"
                                                    className="secondary-btn small-btn"
                                                    onClick={() =>
                                                        setConfirmDeleteId(null)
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
                                                    setConfirmDeleteId(conv.id)
                                                }
                                            >
                                                Delete
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {pagination.totalPages > 1 && (
                        <div className="pagination-bar">
                            <button
                                type="button"
                                className="secondary-btn small-btn"
                                disabled={page <= 1}
                                onClick={() => {
                                    setPage((p) => Math.max(1, p - 1));
                                    setLoadingList(true);
                                }}
                            >
                                Previous
                            </button>
                            <span className="muted-text">
                                Page {pagination.page} of{" "}
                                {pagination.totalPages}
                            </span>
                            <button
                                type="button"
                                className="secondary-btn small-btn"
                                disabled={page >= pagination.totalPages}
                                onClick={() => {
                                    setPage((p) =>
                                        Math.min(pagination.totalPages, p + 1)
                                    );
                                    setLoadingList(true);
                                }}
                            >
                                Next
                            </button>
                        </div>
                    )}
                </section>

                <section className="panel-card">
                    <div className="panel-title-row">
                        <h4>
                            {selectedConv
                                ? selectedConv.title
                                : "Conversation Preview"}
                        </h4>
                        {selectedConv && (
                            <Link
                                to={`/dashboard/workspaces/${selectedConv.workspaceId}?conversationId=${selectedConv.id}`}
                                className="primary-btn small-btn"
                            >
                                Continue Chat →
                            </Link>
                        )}
                    </div>

                    {!selectedConv ? (
                        <div className="empty-box">
                            <p>
                                Select any conversation from the list to view
                                its messages and source citations.
                            </p>
                        </div>
                    ) : loadingMessages ? (
                        <p className="muted-text">Loading messages...</p>
                    ) : messages.length === 0 ? (
                        <p className="muted-text">
                            No messages recorded in this conversation.
                        </p>
                    ) : (
                        <div className="chat-thread">
                            {messages.map((msg) => (
                                <article
                                    key={msg.id}
                                    className={`chat-bubble ${
                                        msg.role === "user"
                                            ? "chat-bubble-user"
                                            : "chat-bubble-assistant"
                                    }`}
                                >
                                    <div className="chat-bubble-header">
                                        <strong>
                                            {msg.role === "user"
                                                ? "You"
                                                : "Swaola AI"}
                                        </strong>
                                        {msg.role === "assistant" &&
                                            msg.insufficientEvidence && (
                                                <span className="status-badge status-warning">
                                                    Insufficient Evidence
                                                </span>
                                            )}
                                    </div>
                                    <p className="chat-message-content">
                                        {msg.content}
                                    </p>
                                    {msg.role === "assistant" &&
                                        msg.citations.length > 0 && (
                                            <div className="citation-list">
                                                <span className="citation-label">
                                                    Sources:
                                                </span>
                                                {msg.citations.map(
                                                    (cit, idx) => (
                                                        <button
                                                            key={`${cit.chunkId}-${idx}`}
                                                            type="button"
                                                            className="citation-chip"
                                                            onClick={() =>
                                                                handleOpenCitation(
                                                                    cit
                                                                )
                                                            }
                                                        >
                                                            [{idx + 1}]{" "}
                                                            {cit.documentName} ·
                                                            p. {cit.pageNumber}
                                                        </button>
                                                    )
                                                )}
                                            </div>
                                        )}
                                </article>
                            ))}
                        </div>
                    )}
                </section>
            </div>

            {citationModal && (
                <DocumentChunksModal
                    documentId={citationModal.documentId}
                    documentName={citationModal.documentName}
                    initialPageNumber={citationModal.pageNumber}
                    onClose={() => setCitationModal(null)}
                />
            )}
        </div>
    );
}

export default ChatHistoryPage;
