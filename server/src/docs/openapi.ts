export const buildOpenApiSpec = (serverUrl = "http://localhost:5000") => ({
    openapi: "3.1.0",
    info: {
        title: "Swaola Backend API",
        version: "1.2.0",
        description:
            "Student-focused AI study assistant API featuring JWT auth, workspaces, PDF extraction & embeddings, Atlas Vector Search RAG chat, Syllabus Map extraction, and Coverage Audit.",
    },
    servers: [{ url: serverUrl }],
    components: {
        securitySchemes: {
            BearerAuth: {
                type: "http",
                scheme: "bearer",
                bearerFormat: "JWT",
            },
        },
        schemas: {
            ErrorResponse: {
                type: "object",
                properties: {
                    success: { type: "boolean", example: false },
                    message: { type: "string" },
                    errors: {
                        type: "array",
                        items: {
                            type: "object",
                            properties: {
                                field: { type: "string" },
                                message: { type: "string" },
                            },
                        },
                    },
                },
            },
            CoverageStatus: {
                type: "string",
                enum: ["covered", "partial", "missing", "not_checked"],
            },
        },
    },
    security: [{ BearerAuth: [] }],
    tags: [
        { name: "Health" },
        { name: "Auth" },
        { name: "Users" },
        { name: "Workspaces" },
        { name: "Documents" },
        { name: "Search & RAG Chat" },
        { name: "Conversations" },
        { name: "Syllabi" },
        { name: "Coverage Audits" },
        { name: "Background Jobs" },
    ],
    paths: {
        "/api/health": {
            get: {
                tags: ["Health"],
                security: [],
                summary: "Health check",
                responses: { "200": { description: "API is running" } },
            },
        },
        "/api/auth/register": {
            post: {
                tags: ["Auth"],
                security: [],
                summary: "Register a student account",
                responses: { "201": { description: "User registered" } },
            },
        },
        "/api/auth/login": {
            post: {
                tags: ["Auth"],
                security: [],
                summary: "Sign in and obtain a JWT",
                responses: { "200": { description: "Authenticated with JWT" } },
            },
        },
        "/api/auth/me": {
            get: {
                tags: ["Auth"],
                summary: "Get current authenticated user",
                responses: { "200": { description: "Authenticated user" } },
            },
        },
        "/api/users/me": {
            patch: {
                tags: ["Users"],
                summary: "Update profile name or preferred language",
                responses: { "200": { description: "Profile updated" } },
            },
        },
        "/api/users/me/password": {
            patch: {
                tags: ["Users"],
                summary: "Change password and invalidate older JWTs",
                responses: { "200": { description: "Password changed" } },
            },
        },
        "/api/workspaces": {
            get: {
                tags: ["Workspaces"],
                summary: "List owned workspaces with pagination",
                responses: { "200": { description: "Workspaces list" } },
            },
            post: {
                tags: ["Workspaces"],
                summary: "Create a study workspace",
                responses: { "201": { description: "Workspace created" } },
            },
        },
        "/api/workspaces/{id}": {
            get: {
                tags: ["Workspaces"],
                summary: "Get workspace details",
                responses: { "200": { description: "Workspace" } },
            },
            patch: {
                tags: ["Workspaces"],
                summary: "Update workspace",
                responses: { "200": { description: "Workspace updated" } },
            },
            delete: {
                tags: ["Workspaces"],
                summary:
                    "Delete workspace and cascade delete docs, chunks, chats, syllabi, audits, and jobs",
                responses: { "200": { description: "Workspace deleted" } },
            },
        },
        "/api/workspaces/{id}/documents": {
            post: {
                tags: ["Documents"],
                summary: "Upload a PDF to a workspace (multipart field 'file')",
                responses: { "201": { description: "Uploaded & queued" } },
            },
            get: {
                tags: ["Documents"],
                summary: "List documents in a workspace",
                responses: { "200": { description: "Documents list" } },
            },
        },
        "/api/documents/{id}": {
            get: {
                tags: ["Documents"],
                summary: "Get document details",
                responses: { "200": { description: "Document" } },
            },
            delete: {
                tags: ["Documents"],
                summary: "Delete document, chunks, stored PDF, and mark audits stale",
                responses: { "200": { description: "Document deleted" } },
            },
        },
        "/api/documents/{id}/process": {
            post: {
                tags: ["Documents"],
                summary: "Process or retry PDF extraction & embeddings",
                responses: { "200": { description: "Document processed" } },
            },
        },
        "/api/documents/{id}/chunks": {
            get: {
                tags: ["Documents"],
                summary: "Get paginated page-attributed chunks",
                responses: { "200": { description: "Chunks list" } },
            },
        },
        "/api/workspaces/{id}/search": {
            post: {
                tags: ["Search & RAG Chat"],
                summary: "Semantic vector search in an owned workspace",
                responses: { "200": { description: "Search hits" } },
            },
        },
        "/api/workspaces/{id}/chat": {
            post: {
                tags: ["Search & RAG Chat"],
                summary: "Ask a grounded RAG question with citations",
                responses: {
                    "201": { description: "New conversation created & answered" },
                    "200": { description: "Follow-up answered" },
                },
            },
        },
        "/api/conversations": {
            get: {
                tags: ["Conversations"],
                summary: "List user conversations",
                responses: { "200": { description: "Conversations list" } },
            },
        },
        "/api/conversations/{id}": {
            get: {
                tags: ["Conversations"],
                summary: "Get conversation and messages",
                responses: { "200": { description: "Conversation details" } },
            },
            delete: {
                tags: ["Conversations"],
                summary: "Delete conversation and messages",
                responses: { "200": { description: "Deleted" } },
            },
        },
        "/api/workspaces/{id}/syllabi": {
            post: {
                tags: ["Syllabi"],
                summary:
                    "Upload a syllabus PDF (multipart 'file') or paste text ({ title, rawText }) and queue AI extraction",
                requestBody: {
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["rawText"],
                                properties: {
                                    title: { type: "string" },
                                    rawText: { type: "string" },
                                },
                            },
                        },
                        "multipart/form-data": {
                            schema: {
                                type: "object",
                                required: ["file"],
                                properties: {
                                    title: { type: "string" },
                                    file: { type: "string", format: "binary" },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "201": { description: "Syllabus saved and extraction job queued" },
                    "409": { description: "Duplicate syllabus or active job exists" },
                    "429": { description: "AI rate limit exceeded" },
                },
            },
            get: {
                tags: ["Syllabi"],
                summary: "List syllabi in an owned workspace",
                responses: { "200": { description: "Syllabi list" } },
            },
        },
        "/api/syllabi/{id}": {
            get: {
                tags: ["Syllabi"],
                summary: "Get extracted/editable syllabus map with units and topics",
                responses: { "200": { description: "Syllabus detail" } },
            },
            patch: {
                tags: ["Syllabi"],
                summary:
                    "Edit, add, remove, or reorder syllabus units, topics, and subtopics",
                responses: { "200": { description: "Syllabus updated" } },
            },
            delete: {
                tags: ["Syllabi"],
                summary:
                    "Delete syllabus, stored file, and dependent coverage audits/results",
                responses: { "200": { description: "Syllabus deleted" } },
            },
        },
        "/api/syllabi/{id}/confirm": {
            post: {
                tags: ["Syllabi"],
                summary: "Confirm syllabus structure for coverage auditing",
                responses: { "200": { description: "Syllabus confirmed" } },
            },
        },
        "/api/syllabi/{id}/reprocess": {
            post: {
                tags: ["Syllabi"],
                summary: "Re-queue structured AI syllabus extraction",
                responses: { "202": { description: "Extraction queued" } },
            },
        },
        "/api/workspaces/{id}/coverage-audits": {
            post: {
                tags: ["Coverage Audits"],
                summary:
                    "Queue a coverage audit for a confirmed syllabus against selected or all completed study PDFs",
                requestBody: {
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["syllabusId"],
                                properties: {
                                    syllabusId: { type: "string" },
                                    documentIds: {
                                        type: "array",
                                        items: { type: "string" },
                                    },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "202": { description: "Coverage audit job queued" },
                    "400": { description: "Unconfirmed syllabus or unready PDFs" },
                    "409": { description: "Identical active audit already running" },
                    "429": { description: "AI rate limit exceeded" },
                },
            },
            get: {
                tags: ["Coverage Audits"],
                summary: "List historical coverage audits in a workspace",
                responses: { "200": { description: "Audits list" } },
            },
        },
        "/api/coverage-audits/{id}": {
            get: {
                tags: ["Coverage Audits"],
                summary: "Get coverage audit summary, snapshots, and staleness state",
                responses: { "200": { description: "Coverage audit" } },
            },
            delete: {
                tags: ["Coverage Audits"],
                summary: "Delete a coverage audit and its results",
                responses: { "200": { description: "Deleted" } },
            },
        },
        "/api/coverage-audits/{id}/progress": {
            get: {
                tags: ["Coverage Audits"],
                summary: "Poll coverage audit progress and counters",
                responses: { "200": { description: "Progress snapshot" } },
            },
        },
        "/api/coverage-audits/{id}/results": {
            get: {
                tags: ["Coverage Audits"],
                summary:
                    "List paginated topic coverage verdicts, original AI assessments, user overrides, and verified chunk evidence",
                responses: { "200": { description: "Coverage results" } },
            },
        },
        "/api/coverage-audits/{id}/results/{topicId}/override": {
            patch: {
                tags: ["Coverage Audits"],
                summary:
                    "Override a topic coverage status manually (or pass null to restore AI verdict) without mutating aiAssessment",
                responses: { "200": { description: "Override applied & summary updated" } },
            },
        },
        "/api/workspaces/{id}/jobs": {
            get: {
                tags: ["Background Jobs"],
                summary: "List background jobs in a workspace",
                responses: { "200": { description: "Jobs list" } },
            },
        },
        "/api/jobs/{id}": {
            get: {
                tags: ["Background Jobs"],
                summary: "Inspect a background job's attempts, lease, and progress",
                responses: { "200": { description: "Job detail" } },
            },
        },
        "/api/jobs/{id}/cancel": {
            post: {
                tags: ["Background Jobs"],
                summary: "Cancel a queued or running background job",
                responses: { "200": { description: "Job cancelled" } },
            },
        },
    },
});
