import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import WorkspaceChatPanel from "../../components/chat/WorkspaceChatPanel";
import DocumentChunksModal from "../../components/documents/DocumentChunksModal";
import DocumentManager from "../../components/documents/DocumentManager";
import { chatService } from "../../services/chat.service";
import { workspaceService } from "../../services/workspace.service";
import type {
    Citation,
    Conversation,
    DocumentItem,
    Workspace,
} from "../../types/api";

function WorkspaceDetailPage() {
    const { workspaceId = "" } = useParams<{ workspaceId: string }>();
    const [searchParams, setSearchParams] = useSearchParams();
    const activeConversationId = searchParams.get("conversationId");

    const [workspace, setWorkspace] = useState<Workspace | null>(null);
    const [documents, setDocuments] = useState<DocumentItem[]>([]);
    const [conversations, setConversations] = useState<Conversation[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [citationModal, setCitationModal] = useState<{
        documentId: string;
        documentName: string;
        pageNumber: number;
    } | null>(null);

    const refreshConversations = useCallback(async () => {
        if (!workspaceId) {
            return;
        }
        try {
            const res = await chatService.listConversations(1, 20, workspaceId);
            setConversations(res.conversations);
        } catch {
            // Keep existing list if background refresh fails cleanly.
        }
    }, [workspaceId]);

    useEffect(() => {
        if (!workspaceId) {
            return;
        }

        const controller = new AbortController();

        Promise.all([
            workspaceService.getOne(workspaceId, controller.signal),
            chatService.listConversations(1, 20, workspaceId, controller.signal),
        ])
            .then(([wsRes, convRes]) => {
                setWorkspace(wsRes.workspace);
                setConversations(convRes.conversations);
                setError("");
            })
            .catch((err: unknown) => {
                if (err instanceof DOMException && err.name === "AbortError") {
                    return;
                }
                setError(
                    err instanceof Error
                        ? err.message
                        : "Failed to load workspace details."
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
    }, [workspaceId]);

    const handleSelectConversation = (conversationId: string | null) => {
        if (conversationId) {
            setSearchParams({ conversationId });
        } else {
            setSearchParams({});
        }
    };

    const handleConversationUpdated = (nextConversation: Conversation | null) => {
        if (!nextConversation) {
            handleSelectConversation(null);
            return;
        }
        handleSelectConversation(nextConversation.id);
        void refreshConversations();
    };

    const handleOpenCitation = (citation: Citation) => {
        setCitationModal({
            documentId: citation.documentId,
            documentName: citation.documentName,
            pageNumber: citation.pageNumber,
        });
    };

    if (loading) {
        return (
            <section className="panel-card">
                <p className="muted-text">Loading workspace...</p>
            </section>
        );
    }

    if (error || !workspace) {
        return (
            <section className="panel-card">
                <div className="alert-banner alert-error">
                    {error || "Workspace not found."}
                </div>
                <Link to="/dashboard/workspaces" className="secondary-btn">
                    ← Back to Workspaces
                </Link>
            </section>
        );
    }

    return (
        <div className="page-stack">
            <section className="section-header-card">
                <div>
                    <Link to="/dashboard/workspaces" className="text-link">
                        ← All Workspaces
                    </Link>
                    <h3 style={{ marginTop: "6px" }}>{workspace.name}</h3>
                    <p>
                        {workspace.description ||
                            "Upload PDFs and ask Swaola questions grounded in your materials."}
                    </p>
                </div>

                <div className="inline-controls">
                    <Link
                        to="/dashboard/history"
                        className="secondary-btn small-btn"
                    >
                        All Chat History
                    </Link>
                    <button
                        type="button"
                        className="primary-btn small-btn"
                        onClick={() => handleSelectConversation(null)}
                    >
                        + New Chat
                    </button>
                </div>
            </section>

            <div className="workspace-detail-grid">
                <aside className="panel-card workspace-threads-card">
                    <div className="panel-title-row">
                        <h4>Workspace Chats</h4>
                        <span className="status-badge status-neutral">
                            {conversations.length}
                        </span>
                    </div>

                    {conversations.length === 0 ? (
                        <p className="muted-text">
                            No saved chats in this workspace yet. Ask a question
                            to start one.
                        </p>
                    ) : (
                        <div className="thread-list">
                            {conversations.map((conv) => (
                                <button
                                    key={conv.id}
                                    type="button"
                                    className={`thread-item${
                                        activeConversationId === conv.id
                                            ? " thread-item-active"
                                            : ""
                                    }`}
                                    onClick={() =>
                                        handleSelectConversation(conv.id)
                                    }
                                >
                                    <strong className="thread-title">
                                        {conv.title}
                                    </strong>
                                    <span className="card-meta-date">
                                        {new Date(
                                            conv.updatedAt
                                        ).toLocaleDateString()}
                                    </span>
                                </button>
                            ))}
                        </div>
                    )}
                </aside>

                <WorkspaceChatPanel
                    key={activeConversationId ?? "workspace-new-chat"}
                    workspaceId={workspace.id}
                    documents={documents}
                    activeConversationId={activeConversationId}
                    onConversationChange={handleConversationUpdated}
                    onOpenCitation={handleOpenCitation}
                />
            </div>

            <DocumentManager
                workspaceId={workspace.id}
                onDocumentsChanged={setDocuments}
            />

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

export default WorkspaceDetailPage;
