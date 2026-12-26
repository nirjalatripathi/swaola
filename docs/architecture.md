# Swaola – System Architecture

## 1. Architecture Overview

Swaola will use a modular full-stack architecture.

The application consists of five major parts:

1. Frontend – User interface.
2. Backend – Application logic and API.
3. Database – Stores users, workspaces, documents, and conversations.
4. File Storage – Stores uploaded PDF files.
5. AI and RAG Pipeline – Processes documents and generates answers.

## 2. High-Level Architecture

```text
                STUDENT
                   |
                   v
          REACT FRONTEND
          (TypeScript)
                   |
             HTTP / API
                   |
                   v
          NODE.JS BACKEND
             (Express)
                   |
       +-----------+-----------+
       |           |           |
       v           v           v
   MongoDB     File Storage   AI Services
   Atlas       (PDF Files)    (External API)
       |                       |
       v                       v
   Vector Search          LLM Response
       |
       v
   Relevant Document Chunks
       |
       +----------> Backend
                       |
                       v
                  Frontend
                       |
                       v
                  AI Answer
                with Citations
```

## 3. Frontend Architecture

Technology: React 19, TypeScript, Vite, React Router DOM.

Directory structure (`client/src/`):
- `types/api.ts`: Shared TypeScript contracts matching backend responses (`User`, `Workspace`, `DocumentItem`, `DocumentChunkItem`, `Citation`, `Conversation`, `ChatMessage`, `PaginationMeta`).
- `services/`:
  - `apiClient.ts`: Centralized `fetch` wrapper (`apiRequest`), multipart upload helper with `XMLHttpRequest` progress (`uploadWithProgress`), `ApiError` error normalization, JWT storage (`localStorage`), and `401` unauthorized listener hook. Uses `VITE_API_BASE_URL` (default `http://localhost:5000`).
  - `auth.service.ts`: Registration, login, current user (`GET /api/auth/me`), profile updates (`PATCH /api/users/me`), and password changes (`PATCH /api/users/me/password`).
  - `workspace.service.ts`: Paginated workspace CRUD (`GET/POST/PATCH/DELETE /api/workspaces`).
  - `document.service.ts`: Workspace document listing, PDF upload with progress, processing/retry triggers, chunk retrieval, and deletion.
  - `chat.service.ts`: Workspace RAG chat (`POST /api/workspaces/:id/chat`), conversation history listing/inspection/deletion, and semantic search.
- `context/` & `hooks/`: `AuthProvider` and `useAuth` maintain authenticated user state, verify tokens on startup via `/api/auth/me`, and clear expired/invalid sessions automatically on `401` responses.
- `components/` & `pages/`:
  - Public routes: `/login`, `/register`.
  - Protected dashboard shell (`/dashboard`) with responsive mobile drawer navigation (`Sidebar`, `Header`, `ProtectedRoute`).
  - Views: Overview (`DashboardHome`), `WorkspacesPage`, `WorkspaceDetailPage` (documents + AI chat + per-workspace threads), `DocumentsPage`, `ChatHistoryPage`, `SettingsPage`, plus reusable `DocumentManager`, `DocumentChunksModal` (page-filtered citation inspection), and `WorkspaceChatPanel` (English/Nepali input, optional document scope, citation chips, and insufficient-evidence feedback).

The frontend communicates with the backend exclusively through documented REST APIs and never directly accesses database credentials or AI API keys.

## 4. Backend Architecture

Technology: Node.js, Express.js, TypeScript.

The backend manages application logic.

Main responsibilities:
- Authentication and authorization.
- Workspace management.
- PDF upload and validation.
- PDF text extraction.
- Text chunking.
- Embedding generation.
- Vector search.
- AI API communication.
- Conversation management.
- Citation generation.

The backend will use a modular structure with separate routes, controllers, models, middleware, and services.

## 5. Database Architecture

Technology: MongoDB Atlas.

The database will contain these main collections:

- Users
- Workspaces
- Documents
- DocumentChunks
- Conversations
- Messages

MongoDB Atlas Vector Search will be used to retrieve relevant document chunks based on semantic similarity.

Every private resource must be associated with its owner.

## 6. File Storage Architecture

Uploaded PDF files are managed behind an `IStorageService` abstraction (`server/src/services/storage.service.ts`).

- In local development, `LocalStorageService` stores files on disk using generated UUID keys (`uploads/<ownerId>/<workspaceId>/<uuid>.pdf`), never trusting original uploaded filenames as storage paths.
- In production deployment, this interface can be swapped for cloud-based object storage (such as Cloudflare R2 or AWS S3) without changing controllers or PDF processing logic.
- MongoDB stores file metadata and `storageKey` references rather than the actual PDF binary content.
- The backend controls access to stored files and verifies workspace/document ownership before every operation.

## 7. AI and RAG Architecture

The RAG pipeline has two main stages.

### Stage A: Document Processing (Implemented)

1. Receive uploaded PDF.
2. Validate the PDF (extension, MIME type, size limit, `%PDF-` signature).
3. Store the original file behind `IStorageService`.
4. Extract text and preserve original page numbers (`pdfjs-dist`).
5. Divide text into overlapping chunks per page.
6. Generate 768-dimensional multilingual embeddings (`IEmbeddingProvider` / `GeminiEmbeddingProvider` using `gemini-embedding-001`) in safe batches.
7. Persist chunks, embeddings, and model metadata in MongoDB, marking the document `completed` only after all embeddings succeed (preserving `failed` status and safe retry on partial failures).

### Stage B: Semantic Retrieval & Question Answering (Implemented)

1. Receive the student's question (plus optional `conversationId` for follow-ups, `documentId` filter, and `topK`).
2. Verify workspace (and optional conversation/document) ownership from the verified JWT.
3. Generate a `RETRIEVAL_QUERY` embedding for the question (with recent user-turn context for short follow-up questions).
4. Search for top-K relevant chunks using MongoDB Atlas `$vectorSearch` (`POST /api/workspaces/:id/search` and inside `POST /api/workspaces/:id/chat`).
5. Filter results by authenticated `ownerId`, `workspaceId`, optional `documentId`, and configurable `RAG_MIN_SIMILARITY_SCORE` (default `0.55`).
6. Short-circuit cleanly when retrieved chunks are empty or below threshold (`insufficientEvidence: true`, `citations: []`).
7. Send retrieved excerpts, conversation history window (`RAG_HISTORY_LIMIT`), and strict grounding instructions to the replaceable LLM provider (`ILlmProvider` / `GeminiLlmProvider` using `gemini-3.8-flash`, reusing `GEMINI_API_KEY`).
8. Attach deterministic citations referencing the actual retrieved source documents and page numbers (`documentId`, `documentName`, `pageNumber`, `chunkId`, `score`).
9. Save the `Conversation` and `Message` records and return the grounded answer and citations.

> **LLM Billing & Quota Note:** `GeminiLlmProvider` reuses `GEMINI_API_KEY`. On Google AI Studio's free tier, requests are subject to per-project RPM/RPD rate limits (`429`) and Google's free-tier data terms; production workloads or higher quotas require Google Cloud billing (`gemini-3.8-flash` paid rates: \$0.75 / 1M input tokens and \$3.75 / 1M output tokens through Dec 31, 2026; \$1.50 / 1M input and \$7.50 / 1M output starting Jan 1, 2027). Do not assume unlimited free usage.

### Stage C: Syllabus Map & Coverage Audit (Implemented)

1. **Syllabus Map Extraction (`Syllabus`)**:
   - Students upload a syllabus PDF (`multipart/form-data`, `file` field) or paste syllabus text (`POST /api/workspaces/:id/syllabi`).
   - Syllabi are stored in a dedicated `Syllabi` collection—never inserted into `DocumentChunk`—so RAG chat and coverage audits cannot match a syllabus against itself.
   - A durable `BackgroundJob` (`syllabus_extraction`) extracts page-tagged text via `extractTextFromPdfBuffer`, invokes Gemini structured JSON output (`responseMimeType: "application/json"` with strict Zod validation), separates source-extracted `keywords`/`learningOutcomes` from `aiSuggestedKeywords`, preserves page references, and saves an editable `draft`.
   - Students can edit, add, remove, or reorder Units/Topics/Subtopics (`PATCH /api/syllabi/:id`) and confirm (`POST /api/syllabi/:id/confirm`).
2. **Coverage Audit Engine (`CoverageAudit` & `CoverageResult`)**:
   - Audits run against a **confirmed** syllabus and either user-selected `completed` study documents or all `completed` study documents in the workspace (`POST /api/workspaces/:id/coverage-audits`).
   - Topic queries are batch-embedded (`RETRIEVAL_QUERY`) and searched using hybrid retrieval (Atlas `$vectorSearch` with multi-`documentId` `$in` pre-filters + keyword regex matching on `DocumentChunk`).
   - Gemini evaluates whether retrieved excerpts genuinely *explain* each topic (distinguishing mere mention from explanation). Supporting evidence (`chunkId`, `documentId`, `documentName`, `pageNumber`, verbatim `snippet`) is strictly verified against stored database chunks before persistence; fabricated IDs or failed API/search calls result in `not_checked` rather than falsely claiming `missing`.
   - Historical audit snapshots record `documentSnapshots`, `syllabusRevision`, `aiMetadata`, and `inputHash`. Edits to a syllabus or deletion/reprocessing of a scoped study PDF automatically flag affected audits as `isStale: true`. Users can override individual topic verdicts (`PATCH /api/coverage-audits/:id/results/:topicId/override`) without mutating original `aiAssessment`.

### Background Job Architecture (MongoDB-Backed Durable Queue)

- Swaola uses a MongoDB-backed durable queue (`BackgroundJob` collection + `jobQueue.service.ts`) rather than Redis/BullMQ so the backend runs reliably against the existing MongoDB Atlas cluster without requiring a separate Redis server.
- Supports atomic job claiming (`findOneAndUpdate`), deduplication (`dedupeKey` partial unique index), worker lease expiration & automatic recovery (`reclaimExpiredJobs`), periodic heartbeats, exponential backoff on `429`/`5xx`, concurrency caps (`MAX_CONCURRENT_JOBS`), live progress polling, and explicit cancellation (`POST /api/jobs/:id/cancel`).
- Can run either embedded inside `server.ts` (`JOB_WORKER_EMBEDDED=true`) or as an isolated worker process (`npm run worker` / `npm run start:worker` via `server/src/worker.ts`).

## 8. Authentication and Security

- JWT-based authentication.
- Password hashing.
- Protected API routes.
- Request validation.
- File upload validation.
- User-level data isolation.
- Environment variables for secrets.
- Authorization checks on every private resource.

The backend will determine the authenticated user from the verified token. It will not trust a user ID supplied by the frontend.

## 9. API Communication

The frontend will communicate with the backend using REST endpoints.

Example:

```text
POST   /api/auth/register
POST   /api/auth/login
GET    /api/auth/me

PATCH  /api/users/me
PATCH  /api/users/me/password

POST   /api/workspaces
GET    /api/workspaces
GET    /api/workspaces/:id
PATCH  /api/workspaces/:id
DELETE /api/workspaces/:id

POST   /api/workspaces/:id/documents
GET    /api/workspaces/:id/documents
POST   /api/workspaces/:id/search
POST   /api/workspaces/:id/chat
GET    /api/documents/:id
DELETE /api/documents/:id
POST   /api/documents/:id/process
GET    /api/documents/:id/chunks

GET    /api/conversations
GET    /api/conversations/:id
DELETE /api/conversations/:id

POST   /api/workspaces/:id/syllabi
GET    /api/workspaces/:id/syllabi
GET    /api/syllabi/:id
PATCH  /api/syllabi/:id
DELETE /api/syllabi/:id
POST   /api/syllabi/:id/confirm
POST   /api/syllabi/:id/reprocess

POST   /api/workspaces/:id/coverage-audits
GET    /api/workspaces/:id/coverage-audits
GET    /api/coverage-audits/:id
DELETE /api/coverage-audits/:id
GET    /api/coverage-audits/:id/progress
GET    /api/coverage-audits/:id/results
PATCH  /api/coverage-audits/:id/results/:topicId/override

GET    /api/workspaces/:id/jobs
GET    /api/jobs/:id
POST   /api/jobs/:id/cancel

GET    /api/openapi.json
GET    /api/docs
```

Interactive OpenAPI 3.1 + Scalar documentation is served at `/api/docs` (spec at `/api/openapi.json`).

Long-running PDF processing, syllabus extraction, and coverage audits run asynchronously via durable background jobs rather than blocking HTTP requests.

## 10. Deployment Architecture

Initial deployment plan:

- Frontend: Vercel.
- Backend: Render.
- Database: MongoDB Atlas.
- PDF Storage: Cloud-based storage provider.
- AI: External API provider.

Deployment configuration will be finalized after the local MVP works successfully.

## 11. Architecture Principles

- Keep frontend and backend separate.
- Use TypeScript for maintainability.
- Keep business logic inside services.
- Keep controllers focused on HTTP requests and responses.
- Validate inputs.
- Protect user data.
- Keep AI providers replaceable.
- Write reusable and testable code.
- Avoid unnecessary complexity during the MVP.