# Design Document: Global Hotkey & Local RAG (v1.0 Feature Set)

## Overview

**目标**：让用户感受到"桌面上的私人知识大脑"，7 天留存 > 60%。**所有操作默认本地，零云端依赖。**

This feature adds two capabilities to the Desktop AI Agent:

1. **Global Hotkey Activation** — A system-wide keyboard shortcut (default `CmdOrCtrl+Shift+A`) that wakes the main window and focuses the chat input, regardless of which app is currently in focus. The shortcut is user-configurable and persisted in `app_settings`.

2. **Local Knowledge Base RAG** — Users upload documents (PDF, .docx, .txt, .md) into a local knowledge base. During chat, the system retrieves relevant chunks via vector similarity search and injects them as system context into the LLM prompt. Responses include collapsible source citations.

The two capabilities share a common settings surface (the existing `Setting_Service` KV store) and are otherwise independent subsystems.

---

## Architecture

```mermaid
graph TD
  subgraph Tauri Rust Layer
    A[lib.rs] -->|registers plugin| B[tauri-plugin-global-shortcut]
    B -->|shortcut fired| C[JS event: shortcut-triggered]
  end

  subgraph React Frontend
    C --> D[App.tsx - useEffect hotkey listener]
    D -->|getCurrent().show() + focus| E[Chat InputArea]
    F[KnowledgeModal] -->|fetch| G[knowledgeStore.ts]
    H[sessionStore.ts] -->|SSE done event| I[CitationBlock]
    J[uiStore.ts] -->|knowledgeModalOpen| F
    G -.->|polling every 2s while indexing| K[GET /api/knowledge/list]
  end

  subgraph Express Sidecar :3001
    K --> L[knowledge.router.ts]
    L --> M[knowledge.service.ts]
    M --> N[knowledge.repository.ts]
    M --> O[vector-store/lancedb.ts]
    P[chat.router.ts] --> Q[chat.service.ts]
    Q -->|if RAG enabled| M
    Q -->|stream| R[SSE to frontend]
  end

  subgraph Storage
    N --> S[(SQLite agent.db)]
    O --> T[(LanceDB knowledge.lance)]
  end
```

> Dashed line (polling): frontend polls `GET /api/knowledge/list` every 2 s while any document is in `indexing` status, using exponential backoff (2 s → 4 s → 8 s max) to reduce load.

### Key Flows

**Hotkey flow:**
1. On app start, `App.tsx` reads `global_hotkey` setting from backend.
2. Registers shortcut via `@tauri-apps/plugin-global-shortcut`.
3. On trigger: `getCurrent().show()` → `setFocus()` → dispatch focus event to `InputArea`.
4. On failure: show toast "快捷键注册失败，已自动禁用".

**Ingestion flow:**
1. User drops file onto `UploadZone` → frontend validates `File.size ≤ 50 MB` and extension before sending → `POST /api/knowledge/upload` (multipart).
2. `knowledge.service` parses text, splits into chunks, calls Ollama embedder via `p-queue` (concurrency 3), writes to LanceDB, saves metadata to SQLite.
3. Frontend polls `GET /api/knowledge/list` with exponential backoff while any doc is `indexing`.

**RAG chat flow:**
1. `sessionStore.sendMessage` checks `useRag` on the session and global `rag_enabled` setting.
2. If RAG active: sends `useRag: true` flag in the chat request body.
3. `chat.service` calls `knowledgeService.retrieve(userMessage, 5)`, filters by cosine similarity ≥ 0.5. If retrieval takes > 800 ms, frontend shows loading spinner + "搜索知识库中…".
4. Injects retrieved chunks as a `SystemMessage` before the conversation. RAG retrieval is wrapped in try/catch; on failure, degrades gracefully (no context, `citations: []`).
5. `done` SSE event carries `{ citations: [{source, page, chunkText}] }`. Citations are deduplicated by filename in the service layer (using `Set<string>`).
6. Frontend renders `CitationBlock` below the assistant message.

---

## Components and Interfaces

### Backend — New Domain: `server/src/domain/knowledge/`

#### `knowledge.entity.ts`
```typescript
// 'deleted' reserved for future soft-delete / audit trail
export type KnowledgeDocStatus = 'pending' | 'indexing' | 'indexed' | 'failed' | 'deleted'

export interface KnowledgeDoc {
  id: string
  filename: string
  filePath: string
  fileSize: number
  chunkCount: number
  status: KnowledgeDocStatus
  embeddingModel: string
  errorMessage: string | null
  lastUsedAt: number | null
  createdAt: number
  updatedAt: number
}
```

#### `knowledge.repository.ts`
```typescript
export const knowledgeRepository = {
  findAll(): KnowledgeDoc[]
  findById(id: string): KnowledgeDoc | null
  create(doc: Omit<KnowledgeDoc, 'updatedAt'>): KnowledgeDoc
  updateStatus(id: string, status: KnowledgeDocStatus, extra?: { chunkCount?: number; errorMessage?: string }): void
  updateLastUsed(id: string): void
  delete(id: string): void
}
```

#### `knowledge.service.ts`
```typescript
export const knowledgeService = {
  indexFile(filePath: string, filename: string, fileSize: number): Promise<KnowledgeDoc>
  retrieve(query: string, topK: number): Promise<RetrievedChunk[]>
  deleteDoc(id: string): Promise<void>
  reindexDoc(id: string): Promise<void>
  // reindexAll uses p-queue with concurrency 3 to avoid overwhelming Ollama
  reindexAll(): Promise<void>
  listDocs(): KnowledgeDoc[]
  searchDocs(query: string): KnowledgeDoc[]   // fuzzy match on filename
}

export interface RetrievedChunk {
  source: string       // filename
  page: number | null  // page number if available
  chunkText: string
  score: number        // cosine similarity
}
```

#### `knowledge.router.ts`
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/knowledge/upload` | multipart upload (multer), max 50 MB |
| GET | `/api/knowledge/list` | list all docs |
| GET | `/api/knowledge/search?q=xxx` | fuzzy search by filename (RESTful, cacheable) |
| DELETE | `/api/knowledge/:id` | delete doc + vectors |
| POST | `/api/knowledge/:id/reindex` | reindex single doc |
| POST | `/api/knowledge/reindex-all` | reindex all docs with current embedding model |

> `/api/knowledge/search` uses GET + query param `?q=` instead of POST body for RESTful semantics and easier frontend debouncing.

### Backend — Shared: `server/src/shared/vector-store/lancedb.ts`
```typescript
export async function getVectorStore(): Promise<LanceDB>
export async function addDocuments(docs: Document[], docId: string): Promise<void>
export async function similaritySearch(query: string, k: number, embeddingModel: string): Promise<ScoredDocument[]>
export async function deleteByDocId(docId: string): Promise<void>
// For future preview / debug use
export async function getDocChunks(docId: string): Promise<RetrievedChunk[]>
```

LanceDB path: `~/.ai-agent/knowledge.lance` (same `DATA_DIR` as SQLite).  
Embedder: `OllamaEmbeddings` from `@langchain/ollama`, model from `embedding_model` setting (default `bge-m3`), base URL from `ollama_base_url` setting (default `http://127.0.0.1:11434`).

> **Concurrency note**: LanceDB Node.js bindings can exhibit lock contention under concurrent writes. All ingestion calls are serialized through a `p-queue` instance (concurrency 3) in `knowledge.service`.

### Backend — Modified: `chat.service.ts`

`streamChat` signature extended:
```typescript
export async function streamChat(
  messages: ChatMessage[],
  config: ChatConfig,
  onChunk: (chunk: string) => void,
  signal: AbortSignal,
  ragOptions?: { enabled: boolean; sessionId: string }
): Promise<{ citations: Citation[] }>
```

`chat.router.ts` request body extended:
```typescript
{ messages, config, useRag?: boolean, sessionId?: string }
```

`done` SSE event extended:
```typescript
send('done', { citations: Citation[] })
```

Citation deduplication is performed in `chat.service` using `Set<string>` keyed on `filename` before building the citations array.

### Frontend — New Files

#### `src/stores/knowledgeStore.ts`
```typescript
interface KnowledgeStore {
  docs: KnowledgeDoc[]
  isUploading: boolean
  uploadProgress: Record<string, number>   // filename → 0-100
  ragEnabled: boolean                       // global toggle (default: true)
  loadDocs: () => Promise<void>
  uploadFiles: (files: File[]) => Promise<void>
  deleteDoc: (id: string) => Promise<void>
  reindexDoc: (id: string) => Promise<void>
  reindexAll: () => Promise<void>
  setRagEnabled: (enabled: boolean) => Promise<void>
  startPolling: () => void   // exponential backoff: 2s → 4s → 8s max
  stopPolling: () => void
}
```

#### `src/components/Knowledge/KnowledgeModal.tsx`
Full-screen modal with tabs: document list, upload zone, settings (embedding model, Ollama URL, global RAG toggle). Settings tab shows embedding model comparison note: *bge-m3 推荐用于中英混合内容；nomic-embed-text 适合纯英文场景。*

#### `src/components/Knowledge/UploadZone.tsx`
Drag-and-drop area accepting `.pdf,.docx,.txt,.md`. Shows "单个文件不超过 50MB" hint. Validates `File.size` and extension **client-side before upload** to avoid unnecessary network requests. Per-file progress bars during upload.

#### `src/components/Knowledge/DocList.tsx`
Table of `KnowledgeDoc` rows. Columns: filename, size, chunks, status badge, created_at, actions (delete, reindex). Status `failed` shows tooltip with `errorMessage` (e.g., "文件路径已失效，请检查文件是否存在"). Failed rows also show a "重新选择文件" button to update `filePath` before re-indexing.

#### `src/components/Chat/CitationBlock.tsx`
Collapsible block below assistant messages that used RAG. Each citation renders as `[来源N: filename - 第X页]` with click-to-expand inline preview, copy button for chunk text, and optional "打开原文件" link (Tauri `opener` plugin) when `page` is non-null.

### Frontend — Modified Files

**`src/types.ts`** — add:
```typescript
export interface KnowledgeDoc {
  id: string; filename: string; filePath: string; fileSize: number
  chunkCount: number; status: 'pending'|'indexing'|'indexed'|'failed'|'deleted'
  embeddingModel: string; errorMessage: string | null
  lastUsedAt: number | null; createdAt: number; updatedAt: number
}

export interface Citation {
  source: string; page: number | null; chunkText: string
}

// Session extended:
export interface Session {
  id: string; title: string; configId: string | null
  useRag: boolean   // NEW — default true
  createdAt: number; updatedAt: number
}
```

**`src/stores/uiStore.ts`** — add `knowledgeModalOpen: boolean`, `openKnowledgeModal()`, `closeKnowledgeModal()`.

**`src/stores/sessionStore.ts`** — add:
- `isSearchingKnowledge: boolean` state (shown as "正在搜索知识库..." indicator; triggered when RAG retrieval takes > 800 ms)
- `citations: Record<string, Citation[]>` (messageId → citations)
- Handle `citations` from `done` SSE event
- Pass `useRag` and `sessionId` in chat request body
- `toggleSessionRag(id: string)` action

**`src/App.tsx`** — register global hotkey on mount via `useEffect`.

### Tauri Layer

**`src-tauri/src/lib.rs`** — add `tauri-plugin-global-shortcut` init.

**`src-tauri/capabilities/default.json`** — add:
```json
"global-shortcut:allow-register",
"global-shortcut:allow-is-registered",
"global-shortcut:allow-unregister",
"global-shortcut:allow-unregister-all"
```

---

## Data Models

### SQLite Schema Changes

```sql
-- New table
CREATE TABLE IF NOT EXISTS knowledge_docs (
  id              TEXT PRIMARY KEY,
  filename        TEXT NOT NULL,
  file_path       TEXT NOT NULL,
  file_size       INTEGER NOT NULL,
  chunk_count     INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'pending',
  embedding_model TEXT NOT NULL,
  error_message   TEXT,
  last_used_at    INTEGER,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

-- Existing sessions table: add column (guarded migration)
-- Uses pragma_table_info check to skip if column already exists
ALTER TABLE sessions ADD COLUMN use_rag INTEGER NOT NULL DEFAULT 1;
```

> Migration guard: before executing `ALTER TABLE`, check `PRAGMA table_info(sessions)` for the `use_rag` column. If it exists, skip the statement to ensure idempotent startup.

### New `app_settings` Keys

| Key | Default | Description |
|-----|---------|-------------|
| `global_hotkey` | `CmdOrCtrl+Shift+A` | Active hotkey string; `-disabled` or `""` = inactive |
| `embedding_model` | `bge-m3` | Ollama embedding model name |
| `ollama_base_url` | `http://127.0.0.1:11434` | Ollama server base URL |
| `rag_enabled` | `true` | Global RAG toggle (default on) |

### LanceDB Document Schema

Each LanceDB document (chunk) stores:
```typescript
{
  pageContent: string      // chunk text
  metadata: {
    docId: string          // FK → knowledge_docs.id (indexed for deleteByDocId)
    source: string         // filename
    page: number | null    // page number (PDF) or null
    chunkIndex: number     // position within document
  }
}
```

### Text Splitting Configuration

`RecursiveCharacterTextSplitter` with:
- `chunkSize: 1000` characters
- `chunkOverlap: 200` characters (20% overlap)
- Separators: `["\n\n", "\n", " ", ""]`

> **Model alignment note**: bge-m3 supports up to ~8192 tokens context. A chunkSize of 1000 characters (~250–500 tokens for CJK/mixed text) is well within limits and balances retrieval precision with context coverage. Adjust upward to 2000–3000 characters if retrieval quality is insufficient for long-form documents.

### File Parsing Strategy

| Format | Library | Notes |
|--------|---------|-------|
| `.pdf` | `pdf-parse` | Extracts text + page numbers |
| `.docx` | `mammoth` | Converts to plain text |
| `.txt` / `.md` | Node.js `fs.readFile` | Direct read, UTF-8 |

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

**These properties are verified using property-based tests (fast-check), each running a minimum of 100 random iterations (`{ numRuns: 100 }`).**

### Property 1: Disable hotkey clears registration

*For any* hotkey value that is the empty string or the literal `-disabled`, after saving that value the system should have no active global shortcut registered.

**Validates: Requirements 1.6**

### Property 2: Settings round-trip

*For any* setting key (`global_hotkey`, `embedding_model`, `ollama_base_url`, `rag_enabled`) and any valid string value, writing the value and then reading it back should return the exact same string.

**Validates: Requirements 2.1, 7.1, 7.2**

### Property 3: Invalid hotkey is rejected and previous value is preserved

*For any* invalid or conflicting hotkey string, attempting to save it should result in an error response, and the previously stored hotkey value should remain unchanged.

**Validates: Requirements 2.3**

### Property 4: Invalid upload is rejected

*For any* file that is either larger than 50 MB or has an unsupported extension (not `.pdf`, `.docx`, `.txt`, `.md`), the upload endpoint should return a non-2xx status code with a descriptive error message, and no document record should be created in SQLite.

**Validates: Requirements 3.6, 3.7**

### Property 5: Chunking size invariant

*For any* text content of length greater than `chunkSize`, splitting it with `RecursiveCharacterTextSplitter(chunkSize=1000, chunkOverlap=200)` should produce chunks where every chunk has length ≤ 1000 characters, and adjacent chunks share at least 1 character of overlap (up to 200).

**Validates: Requirements 3.8**

### Property 6: Indexing round-trip

*For any* successfully indexed document, querying SQLite should return a record with `status = 'indexed'` and `chunk_count > 0`, and querying LanceDB filtered by that document's `docId` should return exactly `chunk_count` vectors.

**Validates: Requirements 3.9, 3.11**

### Property 7: Document list renders all required fields

*For any* list of `KnowledgeDoc` objects, the rendered `DocList` component should contain each document's filename, file size, chunk count, status, and `createdAt` value.

**Validates: Requirements 4.1**

### Property 8: Document search filters correctly

*For any* search query string, the filtered document list should contain only documents whose filename includes the query (case-insensitive), and no document whose filename does not match should appear in the results.

**Validates: Requirements 4.2**

### Property 9: Delete removes from all stores

*For any* indexed document, after calling `deleteDoc(id)`, querying SQLite for that `id` should return null, and querying LanceDB filtered by that `docId` should return zero results.

**Validates: Requirements 4.3**

### Property 10: Re-index is idempotent

*For any* indexed document, calling `reindexDoc(id)` should result in the same final state as the initial indexing: `status = 'indexed'`, `chunk_count` equal to the number of chunks produced from the current file content, and the old vectors replaced by new ones.

**Validates: Requirements 4.4**

### Property 11: Failed status shows error message

*For any* `KnowledgeDoc` with `status = 'failed'` and a non-null `errorMessage`, the rendered `DocList` row should display the `errorMessage` in a tooltip or detail element.

**Validates: Requirements 4.6**

### Property 12: RAG retrieval returns at most top-K chunks

*For any* user message sent with RAG enabled, the `knowledgeService.retrieve` call should return at most 5 chunks, and every returned chunk should have a cosine similarity score ≥ 0.5.

**Validates: Requirements 5.1**

### Property 13: RAG context injection is controlled by the enabled flag

*For any* chat request, if `useRag` is `true` and at least one chunk is retrieved above the threshold, the constructed LangChain message array should contain a `SystemMessage` with the chunk content placed before the first `HumanMessage`. Conversely, if `useRag` is `false` or no chunks pass the threshold, the message array should contain no RAG-injected `SystemMessage`.

**Validates: Requirements 5.3, 5.4, 5.5**

### Property 14: Retrieved chunk metadata is complete

*For any* chunk returned by `knowledgeService.retrieve`, the result object should have a non-empty `source` (filename) field and a numeric `chunkIndex` in its metadata.

**Validates: Requirements 5.6**

### Property 15: Citations are deduplicated

*For any* set of retrieved chunks where multiple chunks originate from the same document, the `citations` array in the SSE `done` event should contain that document at most once.

**Validates: Requirements 6.4**

### Property 16: No citations when RAG not used

*For any* chat response produced without RAG context injection (either RAG disabled or no chunks above threshold), the `citations` array in the SSE `done` event should be empty.

**Validates: Requirements 6.5**

### Property 17: Table initialization is idempotent

*For any* number of calls to the `knowledge_docs` table initialization routine, the resulting schema should always be identical — no duplicate tables, no missing columns, no errors on repeated calls.

**Validates: Requirements 8.3**

### Property 18: Session deletion preserves knowledge data

*For any* session deletion, the `knowledge_docs` table row count and LanceDB vector count should remain unchanged before and after the deletion.

**Validates: Requirements 8.4**

### Property 19: Retrieval latency under load

*For any* similarity search query against a vector store containing fewer than 10,000 chunks, the end-to-end time from query submission to first result returned should be less than 500 ms (measured with mocked Ollama embedder returning fixed vectors).

**Validates: Non-functional performance requirement**

### Property 20: Memory stability after bulk indexing

*For any* batch of documents totalling up to 100 MB of raw text, the Node.js process heap increase after indexing completes (and GC runs) should be less than 100 MB above the pre-indexing baseline.

**Validates: Non-functional resource requirement**

---

## Error Handling

### Hotkey Registration Failures
- On `register()` rejection: catch the error, call `settingService.set('global_hotkey', '-disabled')`, emit a toast event to the frontend with message "快捷键注册失败，已自动禁用".
- On settings save with invalid hotkey: return HTTP 422 with `{ error: "快捷键无效或已被占用" }`, do not update the stored value.
- **Onboarding note**: enterprise environments and some antivirus software may intercept global shortcuts. A "测试快捷键" button in settings lets users verify registration status without leaving the app.

### File Upload Errors
- **Client-side pre-validation**: `UploadZone` checks `File.size > 50 * 1024 * 1024` and extension before sending — rejects immediately with inline error, no network request made.
- File > 50 MB (server-side): multer `limits.fileSize` rejects; return HTTP 413 `{ error: "文件超过 50MB 限制" }`.
- Unsupported extension: middleware check before multer disk write; return HTTP 415 `{ error: "不支持的文件类型，请上传 PDF、DOCX、TXT 或 MD 文件" }`.
- Parse failure (corrupt PDF, etc.): catch in `knowledge.service.indexFile`, set `status = 'failed'`, `errorMessage = e.message`, return HTTP 500.

### Embedder Unavailable
- `OllamaEmbeddings` call throws: catch in `knowledge.service`, set `status = 'failed'`, `errorMessage = "Embedder 不可达，请确认 Ollama 已启动"`.
- On app startup: `GET {ollama_base_url}/api/tags` health check; if it fails, emit a non-blocking toast "Ollama 不可达，RAG 功能已暂时禁用". Health check repeats every 30 s in the background; re-enables RAG automatically when Ollama becomes reachable.
- Settings page shows a "一键启动 Ollama" hint (Tauri `opener` to launch terminal command) for users who forget to start Ollama.

### Re-index File Not Found
- `fs.access(filePath)` check before parsing; if missing, set `status = 'failed'`, `errorMessage = "文件路径已失效，请检查文件是否存在"`, return HTTP 404.
- `DocList` shows a "重新选择文件" button on failed rows to let users update `filePath` before retrying.

### LanceDB Errors
- Wrap all LanceDB operations in try/catch; propagate as HTTP 500 with a generic message; log the full error server-side.
- All writes go through `p-queue` (concurrency 3) to prevent lock contention.

### SSE Stream Errors
- Existing `res.on('close')` abort pattern is preserved.
- RAG retrieval errors during streaming: log the error, continue without RAG context (degrade gracefully), set `citations: []` in the `done` event.

---

## Testing Strategy

### Dual Testing Approach

Both unit tests and property-based tests are required. They are complementary:
- Unit tests catch concrete bugs at specific inputs and integration points.
- Property tests verify universal correctness across the full input space.

### Property-Based Testing

**Library**: [`fast-check`](https://github.com/dubzzz/fast-check) for TypeScript (both frontend and backend).

**Configuration**: Each property test runs a minimum of **100 iterations** (`{ numRuns: 100 }`).

**Tag format** (comment above each test):
```
// Feature: local-rag-and-hotkey, Property N: <property_text>
```

Each correctness property from the design document maps to exactly one `fc.assert(fc.property(...))` test.

**Key arbitraries needed**:
- `fc.string()` for hotkey values, setting values, query strings
- `fc.record({ filename, fileSize, status, errorMessage })` for `KnowledgeDoc`
- `fc.array(fc.record({ source, chunkIndex, score }))` for retrieved chunks
- `fc.boolean()` for `useRag` flag
- `fc.nat()` for file sizes (with filter for > 50 MB cases)

**Mocking Ollama**: use `nock` or `msw` to intercept `POST {ollama_base_url}/api/embeddings` and return fixed deterministic vectors, enabling property tests to run without a live Ollama instance.

### Unit Tests

Focus on:
- **Integration points**: `chat.service` RAG injection with mocked `knowledgeService.retrieve`
- **Edge cases**: empty file content, single-chunk documents, zero-result retrieval
- **Error paths**: embedder timeout, file not found during reindex, corrupt PDF parse
- **Schema**: `knowledge_docs` table creation, `sessions.use_rag` column migration guard
- **SSE protocol**: `done` event shape with and without citations
- **UI components**: `CitationBlock` collapse/expand, `UploadZone` file type filtering, `DocList` status badge rendering

### Integration & E2E Tests

- **Playwright**: test hotkey simulation (keyboard events) + file drag-and-drop + citation click-to-expand.
- **E2E happy path**: upload PDF → ask related question → verify citation block appears with correct filename and page number → click citation → verify preview panel opens with copy button.

### Test File Locations

```
server/src/domain/knowledge/__tests__/
  knowledge.service.test.ts     # unit + property tests for service layer
  knowledge.repository.test.ts  # unit tests for SQLite CRUD

server/src/shared/vector-store/__tests__/
  lancedb.test.ts               # unit tests with mocked LanceDB

server/src/domain/chat/__tests__/
  chat.service.test.ts          # RAG injection property tests

src/components/Knowledge/__tests__/
  CitationBlock.test.tsx
  DocList.test.tsx
  UploadZone.test.tsx

src/stores/__tests__/
  knowledgeStore.test.ts
```

### Polling and Async Testing

- Use `vi.useFakeTimers()` to test the exponential backoff polling loop in `knowledgeStore`.
- Mock `fetch` responses to simulate `indexing → indexed` status transitions.
