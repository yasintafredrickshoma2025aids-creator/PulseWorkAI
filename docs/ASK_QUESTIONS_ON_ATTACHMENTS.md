# Ask Questions on Attachment Documents

This document describes the RAG (Retrieval-Augmented Generation) pipeline that lets users upload documents as task attachments and ask questions about their contents.

---

## Architecture Diagram

```mermaid
flowchart TD
    A[Client uploads document\nPDF / DOCX / TXT] --> B[POST /:id/attachments\nExisting attachment route]
    B --> C[Cloudinary raw storage\npulseworks-task-documents]
    C --> D[POST /:id/attachments/:attachmentId/process]
    D --> E[Fetch buffer from Cloudinary URL]
    E --> F[documentExtractionService\nextractText]
    F --> G{File type?}
    G -- PDF --> H[pdf-parse]
    G -- DOCX --> I[mammoth]
    G -- TXT --> J[UTF-8 decode]
    H & I & J --> K[documentChunkingService\nbuildChunkObjects\n1000 chars / 200 overlap]
    K --> L[embeddingService\ngenerateBatchEmbeddings\nOpenAI text-embedding-3-small]
    L --> M[MongoDB DocumentChunk collection\nwith 1536-dim embedding array]

    N[Client asks question] --> O[POST /:id/attachments/:attachmentId/questions]
    O --> P[generateEmbedding for question]
    P --> Q[vectorSearchService\nMongoDB Atlas \$vectorSearch\ntop-5 cosine similarity]
    Q --> R[Build context string\ncapped at 8000 chars]
    R --> S[OpenRouter chat completion\ngrounded system prompt]
    S --> T[Return answer + source excerpts]
```

---

## Document Upload and Processing Workflow

1. The client uploads a file via `POST /api/tasks/:id/attachments` using the existing attachment endpoint (the file is stored to Cloudinary as a `raw` resource in the `pulseworks-task-documents` folder).
2. The client calls `POST /api/tasks/:id/attachments/:attachmentId/process` to trigger RAG indexing.
3. The server fetches the file buffer from the Cloudinary URL.
4. Text is extracted from the buffer using `documentExtractionService`.
5. The extracted text is split into overlapping chunks by `documentChunkingService`.
6. Each chunk is embedded by `embeddingService` using the OpenAI embeddings API.
7. All chunks are stored in the `documentchunks` MongoDB collection with their embeddings and metadata.
8. The client polls `GET /api/tasks/:id/attachments/:attachmentId/status` until the status is `completed`.
9. The client posts questions via `POST /api/tasks/:id/attachments/:attachmentId/questions`.

---

## Extraction

| Format | Library | Notes |
|--------|---------|-------|
| PDF    | `pdf-parse` | Encrypted PDFs are rejected with HTTP 422 |
| DOCX   | `mammoth` | Extracts raw text; formatting is not preserved |
| TXT    | Node.js built-in | UTF-8 decoded |

All formats are limited to **5 MB** before extraction. Empty or corrupted files return HTTP 422.

---

## Chunking

- **Chunk size:** 1000 characters
- **Overlap:** 200 characters
- Whitespace is normalized (tabs and multiple spaces collapsed, runs of 3+ newlines reduced to 2).
- Each chunk carries metadata: `userId`, `taskId`, `attachmentId`, `filename`, `chunkIndex`, `pageNumber` (PDF only), `createdAt`.

---

## Embedding

- **Model:** `text-embedding-3-small`
- **Dimensions:** 1536
- **Provider:** OpenAI Embeddings API (not OpenRouter)
- **Environment variable:** `OPENAI_API_KEY`
- The same model is used for both document chunks and question queries.
- Missing or empty `OPENAI_API_KEY` returns HTTP 503 with a configuration error — no silent fallback.
- Dimension validation is performed on every response; a mismatch returns HTTP 502.
- Timeout: 20 seconds per embedding call.

---

## MongoDB Atlas Vector Search Setup

### Required Index JSON

Create this index on the `documentchunks` collection in MongoDB Atlas:

```json
{
  "name": "document_chunks_vector_index",
  "type": "vectorSearch",
  "definition": {
    "fields": [
      {
        "type": "vector",
        "path": "embedding",
        "numDimensions": 1536,
        "similarity": "cosine"
      },
      { "type": "filter", "path": "userId" },
      { "type": "filter", "path": "taskId" },
      { "type": "filter", "path": "attachmentId" }
    ]
  }
}
```

### Step-by-Step Atlas Manual Setup

1. Log in to [MongoDB Atlas](https://cloud.mongodb.com) and open your cluster.
2. In the left sidebar, click **Atlas Search**.
3. Select the database that matches your `MONGODB_URI` and choose the **`documentchunks`** collection.
4. Click **Create Search Index**.
5. Select **Atlas Vector Search** (not Atlas Search).
6. Choose **JSON Editor** and paste the JSON above exactly.
7. Click **Next**, review, then click **Create Search Index**.
8. Wait for the index status to show **Active** (usually 1–3 minutes).
9. Test by processing a document and asking a question — the first successful vector query confirms the index is live.

> **Important:** The vector search index must be created manually before the `/questions` endpoint will return results. The application does not create or modify Atlas indexes automatically.

---

## Required Environment Variables

| Variable | Purpose | Required |
|----------|---------|----------|
| `OPENAI_API_KEY` | OpenAI embeddings API key (server-side only, never `VITE_` prefixed) | Yes — for `/process` and `/questions` |
| `OPENROUTER_API_KEY` | OpenRouter key for answer generation | Yes — for `/questions` |
| `OPENROUTER_MODEL` | OpenRouter model identifier (e.g. `openai/gpt-4o-mini`) | Yes — for `/questions` |
| `MONGODB_URI` | MongoDB Atlas connection string (must point to Atlas for vector search) | Yes |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name | Yes |
| `CLOUDINARY_API_KEY` | Cloudinary API key | Yes |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret | Yes |

---

## API Reference

All endpoints require a valid JWT (HttpOnly cookie set at login). `userId` is always derived from the JWT — never from the request body.

### Process Document

**`POST /api/tasks/:id/attachments/:attachmentId/process`**

Triggers text extraction, chunking, and embedding for the specified attachment. Idempotent: re-processing deletes previous chunks and starts fresh.

**Headers:** `Content-Type: application/json` (body optional)

**Success response (200):**
```json
{
  "success": true,
  "message": "Document processed successfully.",
  "chunkCount": 12
}
```

**Error responses:**

| Status | Meaning |
|--------|---------|
| 400 | Invalid task ID |
| 403 | Task does not belong to authenticated user |
| 404 | Task or attachment not found |
| 409 | Document is currently being processed |
| 415 | File type not supported (not PDF/DOCX/TXT) |
| 422 | Encrypted, corrupted, or empty document |
| 502 | Storage fetch or embedding provider error |
| 503 | `OPENAI_API_KEY` not configured |

---

### Ask a Question

**`POST /api/tasks/:id/attachments/:attachmentId/questions`**

Retrieves the most relevant document chunks and generates a grounded answer.

**Request body:**
```json
{
  "question": "What are the main points discussed in this document?"
}
```

**Success response (200):**
```json
{
  "success": true,
  "question": "What are the main points discussed in this document?",
  "answer": "The document discusses...",
  "sources": [
    {
      "filename": "project-report.pdf",
      "chunkIndex": 0,
      "pageNumber": 1,
      "text": "Relevant document excerpt (up to 300 chars)..."
    }
  ]
}
```

**Error responses:**

| Status | Meaning |
|--------|---------|
| 400 | Missing or too-long question (max 1000 chars) |
| 403 | Access denied |
| 404 | Task, attachment, or processed chunks not found |
| 502 | Embedding or AI provider error |
| 503 | Missing API key configuration |
| 504 | AI answer generation timed out (30 s) |

Rate-limited to **20 requests per 15 minutes** per user (shared with other AI endpoints).

---

### Get Processing Status

**`GET /api/tasks/:id/attachments/:attachmentId/status`**

Returns the current processing state of an attachment.

**Success response (200):**
```json
{ "status": "not_processed" }
```
```json
{ "status": "processing" }
```
```json
{ "status": "completed", "chunkCount": 12 }
```
```json
{ "status": "failed", "error": "PDF contains no readable text." }
```

---

## Security

- All endpoints require `protect` middleware (JWT from HttpOnly cookie).
- Task ownership is verified by comparing `task.createdBy` to `req.user._id`.
- Attachment ownership is verified by confirming the attachment subdocument exists on the task.
- `userId` is never read from the request body — it always comes from the authenticated session.
- Document context is injected into the AI prompt using a system instruction that forbids the model from following instructions embedded in document text (prompt injection defence).
- Context is capped at 8000 characters to limit token exposure.
- `/questions` and `/process` require `requireAllowedOrigin` (CORS origin check).

---

## Known Limitations

- **Atlas vector index must be created manually.** The application does not create, modify, or delete Atlas Search indexes. Follow the setup steps above before the `/questions` endpoint will return results.
- **Encrypted PDFs are not supported.** Files with an `/Encrypt` dictionary in their first 8 KB are rejected with HTTP 422.
- **Text-only PDFs.** PDFs that contain only scanned images without an embedded text layer will return HTTP 422 ("PDF contains no readable text").
- **Processing is synchronous.** The `/process` endpoint runs extraction and embedding in-request. Large documents near the 5 MB limit may take several seconds. A `processing` status record is written first so the `/status` endpoint stays consistent.
- **No automatic re-processing.** If the attachment file changes on Cloudinary after processing, the stored chunks become stale. Call `/process` again to refresh.
