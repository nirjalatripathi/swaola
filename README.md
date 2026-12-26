# Swaola

Swaola is an AI-powered document intelligence and study companion built for students. Users organize subjects into workspaces, upload PDF study materials, and ask questions in English or Nepali to receive grounded answers with verifiable document and page citations powered by Retrieval-Augmented Generation (RAG).

## Architecture Overview

- **Frontend (`client/`)**: React 19, TypeScript, Vite, React Router DOM
  - Centralized HTTP and upload progress layer in `client/src/services/apiClient.ts`
  - Resource API services (`auth.service.ts`, `workspace.service.ts`, `document.service.ts`, `chat.service.ts`)
  - Shared authentication context (`AuthProvider`, `useAuth`) with JWT persistence and automatic `401` session clearing
  - Protected dashboard routes for overview, workspaces, PDF upload & chunk inspection, AI RAG chat with clickable page citations, conversation history, and account settings
- **Backend (`server/`)**: Node.js, Express 5, TypeScript, Mongoose, Zod, JWT, bcrypt
  - User authentication and profile/password management (`tokenVersion` invalidation)
  - Workspace CRUD with strict per-user ownership isolation
  - PDF upload validation, `IStorageService` (`LocalStorageService`), `pdfjs-dist` page-preserving extraction, chunking, and asynchronous embedding generation
  - Google Gemini embeddings (`gemini-embedding-001`, 768 dimensions) and MongoDB Atlas Vector Search (`$vectorSearch`)
  - Grounded RAG chat (`GeminiLlmProvider`), deterministic source citations, insufficient-evidence detection, and persistent `Conversation` / `Message` history
- **Database**: MongoDB Atlas & MongoDB Atlas Vector Search

Detailed technical documentation lives in [`docs/`](./docs):
- [`docs/requirements.md`](./docs/requirements.md)
- [`docs/architecture.md`](./docs/architecture.md)
- [`docs/database-design.md`](./docs/database-design.md)

## Environment Configuration

Never commit `.env` files or API secrets. Use the provided `.env.example` templates:

### Backend (`server/.env`)

Copy `server/.env.example` to `server/.env` and configure:
- `PORT=5000`
- `CLIENT_URL=http://localhost:5173`
- `MONGODB_URI=...`
- `JWT_SECRET=...`
- `JWT_EXPIRES_IN=1d`
- `EMBEDDING_PROVIDER=gemini`
- `GEMINI_API_KEY=...`
- `EMBEDDING_MODEL=gemini-embedding-001`
- `EMBEDDING_DIMENSIONS=768`
- `ATLAS_VECTOR_INDEX_NAME=document_chunks_vector_index`
- `LLM_PROVIDER=gemini`
- `LLM_MODEL=gemini-3.8-flash` (or your configured supported Gemini generation model)
- `LLM_MAX_OUTPUT_TOKENS=1024`
- `LLM_TIMEOUT_MS=30000`
- `RAG_MIN_SIMILARITY_SCORE=0.55`
- `RAG_HISTORY_LIMIT=6`
- `AI_RATE_LIMIT_WINDOW_MS=60000` (AI rate limiter window in ms)
- `AI_RATE_LIMIT_MAX_REQUESTS=20` (max requests per window per user on AI endpoints)
- `JOB_WORKER_EMBEDDED=true` (`false` when running a dedicated `npm run worker` process)
- `JOB_POLL_INTERVAL_MS=2000`
- `JOB_LEASE_MS=120000`
- `JOB_HEARTBEAT_MS=20000`
- `MAX_CONCURRENT_JOBS=2`
- `COVERAGE_AUDIT_MAX_TOPICS=80`
- `COVERAGE_AUDIT_TOPIC_DELAY_MS=100`
- `LOG_LEVEL=info`

### Frontend (`client/.env`)

Copy `client/.env.example` to `client/.env` (optional for localhost; defaults to `http://localhost:5000`):
- `VITE_API_BASE_URL=http://localhost:5000`

## Running Locally

### 1. Start the Backend (`http://localhost:5000`)

```bash
cd server
npm install
npm run dev
```

Interactive OpenAPI + Scalar API reference documentation is available at `http://localhost:5000/api/docs` (spec JSON at `/api/openapi.json`).

Optional: run the durable background job worker in a separate process (set `JOB_WORKER_EMBEDDED=false` in the API process):

```bash
cd server
npm run worker
```

### 2. Start the Frontend (`http://localhost:5173`)

In a second terminal:

```bash
cd client
npm install
npm run dev
```

Then open `http://localhost:5173` in your browser.

## Main Application Workflows

1. **Register & Sign In**: Create an account (choosing `"en"` or `"ne"` preferred language) at `/register` and sign in at `/login`.
2. **Workspaces**: Create, edit, and organize subject workspaces at `/dashboard/workspaces`.
3. **PDF Upload & Indexing**: Inside a workspace (or `/dashboard/documents`), upload a `.pdf` file (up to 10 MB). The UI tracks upload progress and polls processing status (`uploaded` -> `processing` -> `completed` / `failed`), allowing retries and chunk/page inspection.
4. **AI Chat & Citations**: Ask questions in English or Nepali in a workspace (`/dashboard/workspaces/:workspaceId`). Answers display clickable `[Document · p. X]` citations that open the extracted chunk viewer focused on that page.
5. **Conversation History**: View, resume, filter by workspace, or delete past conversations from `/dashboard/history`.
6. **Account Settings**: Update display name, preferred language, or password at `/dashboard/settings` (changing your password signs you out of active sessions).

## Testing and Build Commands

### Backend (`server/`)

```bash
cd server
npm run build   # TypeScript compilation check
npm test        # Unit & integration test suite (node:test via tsx)
```

### Frontend (`client/`)

```bash
cd client
npm run build   # TypeScript check (tsc -b) + Vite production build
npm run lint    # oxlint check
npm test        # Frontend API client & service layer unit tests
```

## Known Limitations

- **MongoDB Atlas Vector Search Index**: The `document_chunks_vector_index` index must be configured manually in MongoDB Atlas (768 dimensions, cosine similarity, pre-filtering on `ownerId`, `workspaceId`, and `documentId`).
- **Vector Indexing Eventual Consistency**: Immediately after a PDF finishes processing (`completed`), MongoDB Atlas Vector Search may take 1–2 seconds before newly written chunks appear in `$vectorSearch`.
- **Gemini API Quotas & Billing**: Embeddings and chat completions require a valid `GEMINI_API_KEY` and are subject to Google AI Studio / Cloud quotas and billing limits.
- **No Account Deletion UI yet**: Account deletion remains deferred from earlier backend phases (`User Management Phase 1` covers profile and password updates).
- **Local File Storage**: Uploaded PDFs are stored locally under `server/uploads/` via `LocalStorageService` during development; cloud object storage (R2/S3) should be wired behind `IStorageService` for multi-instance production hosting.
- **Syllabus Map & Coverage Audit UI**: Backend APIs, durable job queue, and tests are implemented; frontend integration for Syllabus Map and Coverage Audit is intentionally left for the upcoming frontend milestone.
