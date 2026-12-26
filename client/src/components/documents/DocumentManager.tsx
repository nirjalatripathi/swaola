import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type ChangeEvent,
    type DragEvent,
} from "react";

import { documentService } from "../../services/document.service";
import type {
    DocumentItem,
    DocumentStatus,
    PaginationMeta,
} from "../../types/api";
import DocumentChunksModal from "./DocumentChunksModal";

const MAX_PDF_BYTES = 10 * 1024 * 1024;

interface DocumentManagerProps {
    workspaceId: string;
    onDocumentsChanged?: (docs: DocumentItem[]) => void;
}

const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) {
        return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const statusLabelMap: Record<DocumentStatus, string> = {
    uploaded: "Queued",
    processing: "Processing...",
    completed: "Ready",
    failed: "Failed",
};

const statusClassMap: Record<DocumentStatus, string> = {
    uploaded: "status-info",
    processing: "status-warning",
    completed: "status-success",
    failed: "status-danger",
};

function DocumentManager({
    workspaceId,
    onDocumentsChanged,
}: DocumentManagerProps) {
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const [documents, setDocuments] = useState<DocumentItem[]>([]);
    const [pagination, setPagination] = useState<PaginationMeta>({
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
    });
    const [page, setPage] = useState(1);
    const [statusFilter, setStatusFilter] = useState<DocumentStatus | "all">(
        "all"
    );
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const [uploading, setUploading] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [dragOver, setDragOver] = useState(false);

    const [busyDocId, setBusyDocId] = useState<string | null>(null);
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [chunkModalDoc, setChunkModalDoc] = useState<{
        id: string;
        name: string;
    } | null>(null);

    const loadDocuments = useCallback(
        async (silent = false) => {
            if (!silent) {
                setLoading(true);
            }
            try {
                const res = await documentService.listByWorkspace(
                    workspaceId,
                    page,
                    20,
                    statusFilter === "all" ? undefined : statusFilter
                );
                setDocuments(res.documents);
                setPagination(res.pagination);
                onDocumentsChanged?.(res.documents);
                setError("");
            } catch (err) {
                setError(
                    err instanceof Error
                        ? err.message
                        : "Failed to load workspace documents."
                );
            } finally {
                if (!silent) {
                    setLoading(false);
                }
            }
        },
        [workspaceId, page, statusFilter, onDocumentsChanged]
    );

    useEffect(() => {
        const controller = new AbortController();

        documentService
            .listByWorkspace(
                workspaceId,
                page,
                20,
                statusFilter === "all" ? undefined : statusFilter,
                controller.signal
            )
            .then((res) => {
                setDocuments(res.documents);
                setPagination(res.pagination);
                onDocumentsChanged?.(res.documents);
                setError("");
            })
            .catch((err: unknown) => {
                if (err instanceof DOMException && err.name === "AbortError") {
                    return;
                }
                setError(
                    err instanceof Error
                        ? err.message
                        : "Failed to load workspace documents."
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
    }, [workspaceId, page, statusFilter, onDocumentsChanged]);

    const hasPendingDocuments = documents.some(
        (doc) => doc.status === "uploaded" || doc.status === "processing"
    );

    useEffect(() => {
        if (!hasPendingDocuments) {
            return;
        }

        const timer = window.setInterval(() => {
            void loadDocuments(true);
        }, 2500);

        return () => {
            window.clearInterval(timer);
        };
    }, [hasPendingDocuments, loadDocuments]);

    const validatePdfFile = (file: File): string | null => {
        const isPdfExtension = file.name.toLowerCase().endsWith(".pdf");
        const isPdfMime =
            file.type === "" || file.type === "application/pdf";

        if (!isPdfExtension || !isPdfMime) {
            return "Only PDF files (.pdf) are supported.";
        }
        if (file.size === 0) {
            return "The selected PDF file is empty.";
        }
        if (file.size > MAX_PDF_BYTES) {
            return "PDF file exceeds the 10 MB upload limit.";
        }
        return null;
    };

    const handleUploadFile = async (file: File) => {
        setError("");
        setNotice("");

        const validationError = validatePdfFile(file);
        if (validationError) {
            setError(validationError);
            return;
        }

        setUploading(true);
        setUploadProgress(0);

        try {
            const res = await documentService.upload(
                workspaceId,
                file,
                setUploadProgress
            );
            setNotice(
                `"${res.document.originalName}" uploaded. Text extraction and indexing are in progress.`
            );
            setPage(1);
            await loadDocuments(true);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "PDF upload failed."
            );
        } finally {
            setUploading(false);
            setUploadProgress(0);
            if (fileInputRef.current) {
                fileInputRef.current.value = "";
            }
        }
    };

    const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
        const selected = event.target.files?.[0];
        if (selected) {
            void handleUploadFile(selected);
        }
    };

    const handleDrop = (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        setDragOver(false);
        const dropped = event.dataTransfer.files?.[0];
        if (dropped) {
            void handleUploadFile(dropped);
        }
    };

    const handleProcess = async (doc: DocumentItem, force: boolean) => {
        setBusyDocId(doc.id);
        setError("");
        setNotice("");

        try {
            const res = await documentService.process(doc.id, force);
            setNotice(
                `Processed "${res.document.originalName}" (${res.chunkCount} chunks indexed).`
            );
            await loadDocuments(true);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to process document."
            );
            await loadDocuments(true);
        } finally {
            setBusyDocId(null);
        }
    };

    const handleDelete = async (docId: string) => {
        setBusyDocId(docId);
        setError("");
        setNotice("");

        try {
            await documentService.remove(docId);
            setConfirmDeleteId(null);
            setNotice("Document and its indexed chunks were deleted.");
            await loadDocuments(true);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to delete document."
            );
        } finally {
            setBusyDocId(null);
        }
    };

    return (
        <section className="panel-card">
            <div className="panel-title-row">
                <div>
                    <h4>Workspace PDFs</h4>
                    <p className="panel-subtitle">
                        Upload textbook chapters, lecture notes, or past papers
                        (PDF, max 10 MB).
                    </p>
                </div>

                <div className="inline-controls">
                    <select
                        aria-label="Filter documents by status"
                        value={statusFilter}
                        onChange={(e) => {
                            setStatusFilter(
                                e.target.value as DocumentStatus | "all"
                            );
                            setPage(1);
                        }}
                    >
                        <option value="all">All statuses</option>
                        <option value="completed">Ready</option>
                        <option value="processing">Processing</option>
                        <option value="uploaded">Queued</option>
                        <option value="failed">Failed</option>
                    </select>
                    <button
                        type="button"
                        className="secondary-btn small-btn"
                        onClick={() => void loadDocuments(false)}
                    >
                        Refresh
                    </button>
                </div>
            </div>

            <div
                className={`upload-dropzone${dragOver ? " upload-dropzone-active" : ""}`}
                onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
            >
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/pdf,.pdf"
                    className="hidden-file-input"
                    id={`pdf-upload-${workspaceId}`}
                    onChange={handleFileChange}
                    disabled={uploading}
                />
                <div>
                    <strong>Drag and drop a PDF here</strong>
                    <p className="muted-text">
                        Or choose a file from your device. Page numbers are
                        preserved for citations.
                    </p>
                </div>
                <label
                    htmlFor={`pdf-upload-${workspaceId}`}
                    className={`primary-btn${uploading ? " disabled-btn" : ""}`}
                >
                    {uploading ? `Uploading ${uploadProgress}%` : "Upload PDF"}
                </label>
            </div>

            {uploading && (
                <div className="progress-track" aria-label="Upload progress">
                    <div
                        className="progress-fill"
                        style={{ width: `${uploadProgress}%` }}
                    />
                </div>
            )}

            {error && <div className="alert-banner alert-error">{error}</div>}
            {notice && (
                <div className="alert-banner alert-success">{notice}</div>
            )}

            {loading ? (
                <p className="muted-text">Loading documents...</p>
            ) : documents.length === 0 ? (
                <div className="empty-box">
                    <p>
                        No PDF documents match this filter yet. Upload a PDF to
                        start asking AI questions.
                    </p>
                </div>
            ) : (
                <div className="doc-list">
                    {documents.map((doc) => {
                        const isBusy = busyDocId === doc.id;
                        return (
                            <div key={doc.id} className="doc-row">
                                <div className="doc-main">
                                    <div className="doc-title-line">
                                        <strong>{doc.originalName}</strong>
                                        <span
                                            className={`status-badge ${statusClassMap[doc.status]}`}
                                        >
                                            {statusLabelMap[doc.status]}
                                        </span>
                                    </div>
                                    <div className="doc-meta-line">
                                        <span>
                                            {formatFileSize(doc.fileSize)}
                                        </span>
                                        <span>
                                            {doc.pageCount > 0
                                                ? `${doc.pageCount} pages`
                                                : "Page count pending"}
                                        </span>
                                        <span>
                                            Uploaded{" "}
                                            {new Date(
                                                doc.createdAt
                                            ).toLocaleDateString()}
                                        </span>
                                    </div>
                                    {doc.errorMessage && (
                                        <p className="feedback-error">
                                            {doc.errorMessage}
                                        </p>
                                    )}
                                </div>

                                <div className="doc-actions">
                                    {doc.status === "completed" && (
                                        <button
                                            type="button"
                                            className="secondary-btn small-btn"
                                            onClick={() =>
                                                setChunkModalDoc({
                                                    id: doc.id,
                                                    name: doc.originalName,
                                                })
                                            }
                                        >
                                            View Chunks
                                        </button>
                                    )}

                                    {(doc.status === "failed" ||
                                        doc.status === "uploaded") && (
                                        <button
                                            type="button"
                                            className="secondary-btn small-btn"
                                            disabled={isBusy}
                                            onClick={() =>
                                                void handleProcess(
                                                    doc,
                                                    doc.status === "failed"
                                                )
                                            }
                                        >
                                            {isBusy
                                                ? "Working..."
                                                : doc.status === "failed"
                                                  ? "Retry"
                                                  : "Process"}
                                        </button>
                                    )}

                                    {confirmDeleteId === doc.id ? (
                                        <div className="confirm-group">
                                            <button
                                                type="button"
                                                className="danger-btn small-btn"
                                                disabled={isBusy}
                                                onClick={() =>
                                                    void handleDelete(doc.id)
                                                }
                                            >
                                                {isBusy
                                                    ? "Deleting..."
                                                    : "Confirm"}
                                            </button>
                                            <button
                                                type="button"
                                                className="secondary-btn small-btn"
                                                disabled={isBusy}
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
                                            disabled={isBusy}
                                            onClick={() =>
                                                setConfirmDeleteId(doc.id)
                                            }
                                        >
                                            Delete
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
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

            {chunkModalDoc && (
                <DocumentChunksModal
                    documentId={chunkModalDoc.id}
                    documentName={chunkModalDoc.name}
                    onClose={() => setChunkModalDoc(null)}
                />
            )}
        </section>
    );
}

export default DocumentManager;
