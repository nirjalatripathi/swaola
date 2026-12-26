import { useEffect, useState } from "react";

import { documentService } from "../../services/document.service";
import type { DocumentChunkItem, PaginationMeta } from "../../types/api";

interface DocumentChunksModalProps {
    documentId: string;
    documentName?: string;
    initialPageNumber?: number | null;
    onClose: () => void;
}

function DocumentChunksModal({
    documentId,
    documentName,
    initialPageNumber = null,
    onClose,
}: DocumentChunksModalProps) {
    const [resolvedName, setResolvedName] = useState(
        documentName ?? "Document"
    );
    const [chunks, setChunks] = useState<DocumentChunkItem[]>([]);
    const [pagination, setPagination] = useState<PaginationMeta>({
        page: 1,
        limit: 50,
        total: 0,
        totalPages: 1,
    });
    const [page, setPage] = useState(1);
    const [pageFilter, setPageFilter] = useState<number | null>(
        initialPageNumber
    );
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        const controller = new AbortController();

        const load = async () => {
            setLoading(true);
            setError("");
            try {
                const chunksPromise = documentService.getChunks(
                    documentId,
                    page,
                    50,
                    controller.signal
                );
                const docPromise = documentName
                    ? Promise.resolve(null)
                    : documentService.getOne(documentId, controller.signal);

                const [chunksRes, docRes] = await Promise.all([
                    chunksPromise,
                    docPromise,
                ]);
                if (docRes?.document.originalName) {
                    setResolvedName(docRes.document.originalName);
                }
                setChunks(chunksRes.chunks);
                setPagination(chunksRes.pagination);
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") {
                    return;
                }
                setError(
                    err instanceof Error
                        ? err.message
                        : "Failed to load extracted document chunks."
                );
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        };

        void load();

        return () => {
            controller.abort();
        };
    }, [documentId, documentName, page]);

    const visibleChunks =
        pageFilter !== null
            ? chunks.filter((chunk) => chunk.pageNumber === pageFilter)
            : chunks;

    return (
        <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`Extracted text chunks for ${resolvedName}`}
        >
            <div className="modal-panel">
                <div className="modal-header">
                    <div>
                        <h4>{resolvedName}</h4>
                        <p className="muted-text">
                            {pagination.total} extracted chunk(s)
                            {pageFilter !== null
                                ? ` · Highlighting Page ${pageFilter}`
                                : ""}
                        </p>
                    </div>
                    <button
                        type="button"
                        className="secondary-btn small-btn"
                        onClick={onClose}
                    >
                        Close
                    </button>
                </div>

                {pageFilter !== null && (
                    <div className="modal-filter-bar">
                        <span>Showing chunks from Page {pageFilter}</span>
                        <button
                            type="button"
                            className="text-link-btn"
                            onClick={() => setPageFilter(null)}
                        >
                            Show all pages in this batch
                        </button>
                    </div>
                )}

                <div className="modal-body">
                    {loading ? (
                        <p className="muted-text">Loading chunks...</p>
                    ) : error ? (
                        <div className="alert-banner alert-error">{error}</div>
                    ) : visibleChunks.length === 0 ? (
                        <div className="empty-box">
                            <p>
                                {pageFilter !== null
                                    ? `No chunks found on Page ${pageFilter} in page batch ${page}.`
                                    : "No extracted chunks found for this document yet."}
                            </p>
                        </div>
                    ) : (
                        <div className="chunk-list">
                            {visibleChunks.map((chunk) => (
                                <article
                                    key={chunk.id}
                                    className={`chunk-card${
                                        pageFilter === chunk.pageNumber
                                            ? " chunk-card-highlighted"
                                            : ""
                                    }`}
                                >
                                    <div className="chunk-card-meta">
                                        <span className="status-badge status-info">
                                            Page {chunk.pageNumber}
                                        </span>
                                        <span className="status-badge status-neutral">
                                            Chunk #{chunk.chunkIndex + 1}
                                        </span>
                                        <span
                                            className={`status-badge ${
                                                chunk.hasEmbedding
                                                    ? "status-success"
                                                    : "status-warning"
                                            }`}
                                        >
                                            {chunk.hasEmbedding
                                                ? "Indexed"
                                                : "Not embedded"}
                                        </span>
                                    </div>
                                    <p className="chunk-text">{chunk.text}</p>
                                </article>
                            ))}
                        </div>
                    )}
                </div>

                {pagination.totalPages > 1 && (
                    <div className="modal-footer pagination-bar">
                        <button
                            type="button"
                            className="secondary-btn small-btn"
                            disabled={page <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                        >
                            Previous
                        </button>
                        <span className="muted-text">
                            Batch {pagination.page} of {pagination.totalPages}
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
            </div>
        </div>
    );
}

export default DocumentChunksModal;
