import {
    useEffect,
    useRef,
    useState,
    type FormEvent,
    type KeyboardEvent,
} from "react";

import { chatService } from "../../services/chat.service";
import type {
    ChatMessage,
    Citation,
    Conversation,
    DocumentItem,
} from "../../types/api";

interface WorkspaceChatPanelProps {
    workspaceId: string;
    documents: DocumentItem[];
    activeConversationId: string | null;
    onConversationChange: (conversation: Conversation | null) => void;
    onOpenCitation: (citation: Citation) => void;
}

function WorkspaceChatPanel({
    workspaceId,
    documents,
    activeConversationId,
    onConversationChange,
    onOpenCitation,
}: WorkspaceChatPanelProps) {
    const [conversation, setConversation] = useState<Conversation | null>(null);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [loadingHistory, setLoadingHistory] = useState<boolean>(() =>
        Boolean(activeConversationId)
    );

    const [question, setQuestion] = useState("");
    const [selectedDocumentId, setSelectedDocumentId] = useState("");
    const [sending, setSending] = useState(false);
    const [error, setError] = useState("");

    // Avoid re-fetching the conversation immediately after creating/continuing it locally.
    const skipFetchIdRef = useRef<string | null>(null);
    const bottomRef = useRef<HTMLDivElement | null>(null);

    const completedDocuments = documents.filter(
        (doc) => doc.status === "completed"
    );

    useEffect(() => {
        if (!activeConversationId) {
            return;
        }

        if (skipFetchIdRef.current === activeConversationId) {
            skipFetchIdRef.current = null;
            return;
        }

        const controller = new AbortController();

        chatService
            .getConversation(activeConversationId, 1, 50, controller.signal)
            .then((res) => {
                setConversation(res.conversation);
                setMessages(res.messages);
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
                    setLoadingHistory(false);
                }
            });

        return () => {
            controller.abort();
        };
    }, [activeConversationId]);

    useEffect(() => {
        if (messages.length > 0) {
            bottomRef.current?.scrollIntoView({ behavior: "smooth" });
        }
    }, [messages.length]);

    const handleStartNewChat = () => {
        skipFetchIdRef.current = null;
        setConversation(null);
        setMessages([]);
        setError("");
        setLoadingHistory(false);
        onConversationChange(null);
    };

    const submitQuestion = async () => {
        const trimmed = question.trim();
        if (trimmed.length < 2) {
            setError("Please enter a question with at least 2 characters.");
            return;
        }

        setError("");
        setSending(true);

        try {
            const response = await chatService.sendWorkspaceChat(workspaceId, {
                question: trimmed,
                conversationId: activeConversationId ?? undefined,
                documentId: selectedDocumentId || undefined,
            });

            skipFetchIdRef.current = response.conversation.id;
            setConversation(response.conversation);
            setMessages((prev) => [
                ...prev,
                response.userMessage,
                response.assistantMessage,
            ]);
            setQuestion("");
            onConversationChange(response.conversation);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to generate AI response. Please try again."
            );
        } finally {
            setSending(false);
        }
    };

    const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void submitQuestion();
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            if (!sending) {
                void submitQuestion();
            }
        }
    };

    return (
        <section className="panel-card chat-panel">
            <div className="panel-title-row">
                <div>
                    <h4>
                        {conversation
                            ? conversation.title
                            : "Ask Swaola AI Assistant"}
                    </h4>
                    <p className="panel-subtitle">
                        Answers are grounded strictly in your uploaded PDFs and
                        support both English and Nepali.
                    </p>
                </div>

                <div className="inline-controls">
                    <label htmlFor="chat-doc-scope" className="sr-only">
                        Filter chat by document
                    </label>
                    <select
                        id="chat-doc-scope"
                        value={selectedDocumentId}
                        onChange={(e) => setSelectedDocumentId(e.target.value)}
                    >
                        <option value="">
                            All ready PDFs ({completedDocuments.length})
                        </option>
                        {completedDocuments.map((doc) => (
                            <option key={doc.id} value={doc.id}>
                                {doc.originalName}
                            </option>
                        ))}
                    </select>

                    {activeConversationId && (
                        <button
                            type="button"
                            className="secondary-btn small-btn"
                            onClick={handleStartNewChat}
                        >
                            + New Chat
                        </button>
                    )}
                </div>
            </div>

            {completedDocuments.length === 0 && (
                <div className="alert-banner alert-warning">
                    No processed PDFs are ready in this workspace yet. Upload a
                    PDF and wait for its status to become{" "}
                    <strong>Ready</strong> before asking questions.
                </div>
            )}

            <div className="chat-thread" aria-live="polite">
                {loadingHistory ? (
                    <p className="muted-text">Loading conversation...</p>
                ) : messages.length === 0 ? (
                    <div className="empty-box chat-empty">
                        <p>
                            Ask anything about your study materials — definitions,
                            summaries, formulas, or Nepali/English explanations.
                        </p>
                        <div className="sample-prompts">
                            <button
                                type="button"
                                className="secondary-btn small-btn"
                                onClick={() =>
                                    setQuestion(
                                        "Summarize the key concepts covered in these documents."
                                    )
                                }
                            >
                                Summarize key concepts
                            </button>
                            <button
                                type="button"
                                className="secondary-btn small-btn"
                                onClick={() =>
                                    setQuestion(
                                        "यस दस्तावेजको मुख्य सारांश नेपालीमा लेख्नुहोस्।"
                                    )
                                }
                            >
                                नेपालीमा सारांश सोध्नुहोस्
                            </button>
                        </div>
                    </div>
                ) : (
                    messages.map((msg) => (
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
                                    {msg.role === "user" ? "You" : "Swaola AI"}
                                </strong>
                                {msg.role === "assistant" &&
                                    msg.insufficientEvidence && (
                                        <span className="status-badge status-warning">
                                            Insufficient Evidence
                                        </span>
                                    )}
                            </div>

                            <p className="chat-message-content">{msg.content}</p>

                            {msg.role === "assistant" &&
                                msg.citations.length > 0 && (
                                    <div className="citation-list">
                                        <span className="citation-label">
                                            Sources:
                                        </span>
                                        {msg.citations.map((cit, idx) => (
                                            <button
                                                key={`${cit.chunkId}-${idx}`}
                                                type="button"
                                                className="citation-chip"
                                                onClick={() =>
                                                    onOpenCitation(cit)
                                                }
                                                title={
                                                    typeof cit.score ===
                                                    "number"
                                                        ? `Similarity score: ${cit.score.toFixed(3)}`
                                                        : "Inspect source chunk"
                                                }
                                            >
                                                [{idx + 1}] {cit.documentName}{" "}
                                                · p. {cit.pageNumber}
                                            </button>
                                        ))}
                                    </div>
                                )}
                        </article>
                    ))
                )}

                {sending && (
                    <div className="chat-bubble chat-bubble-assistant chat-loading-bubble">
                        <div className="spinner" aria-hidden="true" />
                        <span>
                            Searching document chunks and generating grounded
                            answer...
                        </span>
                    </div>
                )}

                <div ref={bottomRef} />
            </div>

            {error && <div className="alert-banner alert-error">{error}</div>}

            <form className="chat-composer" onSubmit={handleSubmit}>
                <label htmlFor="chat-question-input" className="sr-only">
                    Ask a question about your documents
                </label>
                <textarea
                    id="chat-question-input"
                    rows={3}
                    placeholder="Ask a question in English or Nepali (Press Enter to send, Shift+Enter for new line)..."
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={handleKeyDown}
                    maxLength={2000}
                    disabled={sending}
                />
                <div className="chat-composer-footer">
                    <span className="muted-text">
                        {question.trim().length}/2000 characters
                    </span>
                    <button
                        type="submit"
                        className="primary-btn"
                        disabled={sending || question.trim().length < 2}
                    >
                        {sending ? "Generating..." : "Ask Swaola"}
                    </button>
                </div>
            </form>
        </section>
    );
}

export default WorkspaceChatPanel;
