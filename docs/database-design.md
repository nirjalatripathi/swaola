# Swaola – Database Design

## 1. Database Overview

Swaola will use MongoDB Atlas as its primary database.

MongoDB stores application data in collections. Each collection contains documents representing records.

The initial database will have six main collections:

1. Users
2. Workspaces
3. Documents
4. DocumentChunks
5. Conversations
6. Messages

## 2. Users Collection

Stores registered user information.

| Field | Data Type | Description |
|---|---|---|
| _id | ObjectId | Unique user ID |
| name | String | User's full name |
| email | String | Unique email address |
| passwordHash | String | Hashed password (`select: false`) |
| preferredLanguage | String | `"en"` (English) or `"ne"` (Nepali) |
| tokenVersion | Number | Incremented on password change to invalidate older JWTs |
| createdAt | Date | Account creation date |
| updatedAt | Date | Last update date |

Security:
- Email must be unique.
- Passwords must be hashed before storage.
- Never store plain-text passwords.

## 3. Workspaces Collection

Stores workspaces created by users.

| Field | Data Type | Description |
|---|---|---|
| _id | ObjectId | Unique workspace ID |
| ownerId | ObjectId | Reference to Users |
| name | String | Workspace name |
| description | String | Workspace description |
| createdAt | Date | Creation date |
| updatedAt | Date | Last update date |

Example workspace names:
- Computer Science
- Database Management
- Mathematics
- Research Papers

Each workspace belongs to one user.

## 4. Documents Collection

Stores metadata about uploaded PDF files.

| Field | Data Type | Description |
|---|---|---|
| _id | ObjectId | Unique document ID |
| workspaceId | ObjectId | Reference to Workspaces |
| ownerId | ObjectId | Reference to Users |
| originalName | String | Original PDF filename |
| storageKey | String | File storage identifier |
| mimeType | String | Uploaded file type |
| fileSize | Number | File size in bytes |
| status | String | Processing status |
| pageCount | Number | Number of PDF pages |
| errorMessage | String | Processing error, if any |
| embeddingModel | String | Embedding model used for chunks |
| embeddingDimensions | Number | Vector dimensions used for chunks |
| createdAt | Date | Upload date |
| updatedAt | Date | Last update date |

Possible document statuses:

- uploaded
- processing
- completed
- failed

The actual PDF file will be stored in external file storage, not directly inside this collection.

## 5. DocumentChunks Collection

Stores extracted PDF text divided into smaller sections.

Each chunk will have its own embedding vector for semantic search.

| Field | Data Type | Description |
|---|---|---|
| _id | ObjectId | Unique chunk ID |
| documentId | ObjectId | Reference to Documents |
| workspaceId | ObjectId | Reference to Workspaces |
| ownerId | ObjectId | Reference to Users |
| chunkIndex | Number | Position of the chunk |
| text | String | Extracted text |
| pageNumber | Number | Source PDF page |
| embedding | Array of Numbers | Vector representation |
| embeddingModel | String | Model used to generate embedding |
| embeddingDimensions | Number | Vector length (default 768) |
| embeddingUpdatedAt | Date | Timestamp when embedding was stored |
| createdAt | Date | Creation date |

Important:
- Preserve the original page number during extraction.
- Store the embedding model information consistently (`gemini-embedding-001`, 768 dimensions).
- Chunk size defaults to 1000 characters with 150-character overlap.

## 6. Conversations Collection

Stores AI chat conversations.

| Field | Data Type | Description |
|---|---|---|
| _id | ObjectId | Unique conversation ID |
| ownerId | ObjectId | Reference to Users |
| workspaceId | ObjectId | Reference to Workspaces |
| title | String | Conversation title |
| createdAt | Date | Creation date |
| updatedAt | Date | Last activity |

A conversation belongs to one user and one workspace.

## 7. Messages Collection

Stores individual messages inside conversations.

| Field | Data Type | Description |
|---|---|---|
| _id | ObjectId | Unique message ID |
| conversationId | ObjectId | Reference to Conversations |
| ownerId | ObjectId | Reference to Users |
| role | String | user or assistant |
| content | String | Message content |
| citations | Array | Referenced document pages (`documentId`, `documentName`, `pageNumber`, `chunkId`, `score`) |
| insufficientEvidence | Boolean | True when retrieved context was insufficient to answer |
| createdAt | Date | Message timestamp |

Example citation structure:

```json
{
  "documentId": "document_object_id",
  "documentName": "biology-notes.pdf",
  "pageNumber": 12,
  "chunkId": "chunk_object_id"
}
```

A user message normally has no citations. An assistant message can contain one or more citations.

## 8. Database Relationships

```text
USERS
  |
  |---- WORKSPACES
  |        |
  |        |---- DOCUMENTS
  |        |        |
  |        |        |---- DOCUMENT CHUNKS
  |        |
  |        |---- CONVERSATIONS
  |                 |
  |                 |---- MESSAGES
```

Relationship explanation:

- One user can own multiple workspaces.
- One workspace can contain multiple documents.
- One document can produce multiple document chunks.
- One workspace can contain multiple conversations.
- One conversation can contain multiple messages.

## 9. Important Database Indexes

The following indexes will improve lookup performance:

### Users
- Unique index on email.

### Workspaces
- Index on ownerId.

### Documents
- Index on workspaceId.
- Compound index on ownerId and workspaceId.

### DocumentChunks
- Index on documentId.
- Index on workspaceId and ownerId.
- MongoDB Atlas Vector Search index on embedding.

### Conversations
- Index on `{ ownerId: 1, updatedAt: -1 }`.
- Compound index on `{ ownerId: 1, workspaceId: 1, updatedAt: -1 }`.

### Messages
- Index on `{ conversationId: 1, createdAt: 1 }`.
- Compound index on `{ ownerId: 1, conversationId: 1, createdAt: 1 }`.

- `DocumentChunks` includes `{ ownerId: 1, workspaceId: 1, documentId: 1 }` and `{ documentId: 1, chunkIndex: 1 }` for filtered and ordered chunk retrieval, and `Workspaces` includes `{ ownerId: 1, updatedAt: -1 }` for paginated workspace listing.
- **MongoDB Atlas Vector Search Index (Manual Setup Required):**
  - Collection: `documentchunks`
  - Index Name: `document_chunks_vector_index` (configurable via `ATLAS_VECTOR_INDEX_NAME`)
  - Index Type: `vectorSearch`
  - Vector Field: `embedding` (`numDimensions: 768`, `similarity: "cosine"`)
  - Filter Fields: `ownerId`, `workspaceId`, `documentId`
  - Definition file: `server/src/config/atlasVectorIndex.json`

```json
{
  "fields": [
    {
      "type": "vector",
      "path": "embedding",
      "numDimensions": 768,
      "similarity": "cosine"
    },
    {
      "type": "filter",
      "path": "ownerId"
    },
    {
      "type": "filter",
      "path": "workspaceId"
    },
    {
      "type": "filter",
      "path": "documentId"
    }
  ]
}
```

## 10. Syllabus Map, Coverage Audit & Durable Job Collections

In addition to the core six collections, the Syllabus Map and Coverage Audit milestone adds:

- **`Syllabi` (`server/src/models/Syllabus.ts`)**: Stores uploaded PDF (`storageKey`) or pasted syllabus text separately from `DocumentChunk`, `inputHash`, `status` (`processing | draft | confirmed | failed`), `revision`, `extractionMetadata`, and editable `units -> topics -> subtopics` hierarchy with `origin` (`extracted | ai_suggested | user_added`) and `sourcePageNumber`. Indexed on `{ ownerId: 1, workspaceId: 1, createdAt: -1 }` and `{ ownerId: 1, workspaceId: 1, inputHash: 1 }`.
- **`CoverageAudits` (`server/src/models/CoverageAudit.ts`)**: Stores historical coverage audit runs, `syllabusRevision`, `documentScope`, immutable `documentSnapshots`, `inputHash`, `isStale` / `staleReason`, `status`, live `progress`, aggregate `summary`, and `aiMetadata`. Indexed on `{ ownerId: 1, workspaceId: 1, createdAt: -1 }`, `{ ownerId: 1, syllabusId: 1, createdAt: -1 }`, `{ ownerId: 1, inputHash: 1, createdAt: -1 }`, and `{ ownerId: 1, "documentSnapshots.documentId": 1 }`.
- **`CoverageResults` (`server/src/models/CoverageResult.ts`)**: Stores per-topic evaluations in a separate collection (`effectiveStatus`, untouched `aiAssessment`, separate `userOverride`, and DB-verified `evidence[]` referencing stored `documentId`, `chunkId`, `pageNumber`, and `snippet`). Indexed on `{ auditId: 1, order: 1 }`, `{ auditId: 1, effectiveStatus: 1, order: 1 }`, unique `{ auditId: 1, topicId: 1 }`, and `{ ownerId: 1, workspaceId: 1 }`.
- **`BackgroundJobs` (`server/src/models/BackgroundJob.ts`)**: Durable job records (`jobType`, `targetId`, `dedupeKey`, `status`, `attempts`, `maxAttempts`, `nextRunAt`, `workerId`, `leaseExpiresAt`, `heartbeatAt`, `progress`, `lastError`). Indexed for polling, lease recovery, and partial-unique deduplication on active jobs (`queued` / `running`).

## 11. Data Security

- Every private resource must be associated with its owner.
- Users must only access their own workspaces, documents, chunks, conversations, syllabi, audits, results, and jobs.
- Ownership must be checked on the backend.
- Never trust ownerId sent by the frontend.
- Vector searches must filter results by authenticated owner and workspace.
- Deleting a document removes its associated chunks and stored PDF, and marks affected `CoverageAudit`s stale.
- Deleting a workspace cascades cleanup across documents, chunks, stored PDFs, conversations, messages, syllabi, coverage audits, coverage results, and background jobs.

## 12. Database Design Goal

The database should be:

- Secure.
- Easy to maintain.
- Suitable for semantic search.
- Scalable as the number of documents increases.
- Organized for future features such as summaries, quizzes, and flashcards.