# Implementation Plan: Global Hotkey & Local RAG

## Overview

Implement the global hotkey activation and local knowledge base RAG features in two parallel tracks: (1) Tauri + frontend hotkey wiring, and (2) backend knowledge domain + RAG pipeline + frontend UI. Tasks are ordered so each step integrates into the previous one with no orphaned code.

## Tasks

- [x] 1. Install dependencies and update DB schema
  - Run `npm install @langchain/community @langchain/ollama @lancedb/lancedb pdf-parse mammoth multer p-queue` in `server/`
  - Run `npm install @tauri-apps/plugin-global-shortcut` in the frontend
  - Add `tauri-plugin-global-shortcut` to `src-tauri/Cargo.toml` under `[dependencies]`
  - In `server/src/shared/db.ts`, add `CREATE TABLE IF NOT EXISTS knowledge_docs` with all columns from the design schema
  - Add migration guard for `sessions.use_rag` column: check `PRAGMA table_info(sessions)` before `ALTER TABLE sessions ADD COLUMN use_rag INTEGER NOT NULL DEFAULT 1`
  - _Requirements: 8.1, 8.3_

- [x] 2. Backend — knowledge entity, repository, and vector store
  - [x] 2.1 Create `server/src/domain/knowledge/knowledge.entity.ts` with `KnowledgeDocStatus` type and `KnowledgeDoc` interface as defined in the design
    - _Requirements: 8.1_
  - [x] 2.2 Create `server/src/domain/knowledge/knowledge.repository.ts` with `findAll`, `findById`, `create`, `updateStatus`, `updateLastUsed`, `delete` using `better-sqlite3` sync API
    - _Requirements: 4.1, 4.3, 8.1, 8.3_
  - [ ]* 2.3 Write unit tests for knowledge repository CRUD
    - Test `create`, `findById`, `updateStatus`, `delete` with an in-memory SQLite instance
    - _Requirements: 8.1_
  - [x] 2.4 Create `server/src/shared/vector-store/lancedb.ts` with `getVectorStore`, `addDocuments`, `similaritySearch`, `deleteByDocId`, `getDocChunks`
    - LanceDB path: `~/.ai-agent/knowledge.lance` (respect `DATA_DIR` env var)
    - Use `OllamaEmbeddings` from `@langchain/ollama`, model from `embedding_model` setting, base URL from `ollama_base_url` setting
    - _Requirements: 3.9, 4.3, 5.1, 8.2_
  - [ ]* 2.5 Write property test for indexing round-trip (Property 6)
    - **Property 6: Indexing round-trip**
    - **Validates: Requirements 3.9, 3.11**
    - After indexing, SQLite record has `status = 'indexed'` and `chunk_count > 0`; LanceDB filtered by `docId` returns exactly `chunk_count` vectors
    - Mock Ollama embedder with `nock` returning fixed vectors

- [x] 3. Backend — knowledge service
  - [x] 3.1 Create `server/src/domain/knowledge/knowledge.service.ts` with `indexFile`, `retrieve`, `deleteDoc`, `reindexDoc`, `reindexAll`, `listDocs`, `searchDocs`
    - `indexFile`: parse file by extension (pdf-parse / mammoth / fs.readFile), split with `RecursiveCharacterTextSplitter(chunkSize: 1000, chunkOverlap: 200)`, embed via `p-queue` (concurrency 3), write to LanceDB, save metadata to SQLite
    - `retrieve`: call `similaritySearch`, filter by score ≥ 0.5, return top-K `RetrievedChunk[]`, call `updateLastUsed`
    - `reindexAll`: iterate all docs, enqueue each via `p-queue` (concurrency 3)
    - `searchDocs`: case-insensitive filename substring match
    - _Requirements: 3.5, 3.8, 3.9, 3.11, 3.13, 4.2, 4.3, 4.4, 4.5, 5.1, 5.6_
  - [ ]* 3.2 Write property test for invalid upload rejection (Property 4)
    - **Property 4: Invalid upload is rejected**
    - **Validates: Requirements 3.6, 3.7**
    - For any file > 50 MB or unsupported extension, `indexFile` should throw and no SQLite record should be created
  - [ ]* 3.3 Write property test for chunking size invariant (Property 5)
    - **Property 5: Chunking size invariant**
    - **Validates: Requirements 3.8**
    - For any text > `chunkSize`, all produced chunks have length ≤ 1000 and adjacent chunks share ≥ 1 character overlap
  - [ ]* 3.4 Write property test for document search filtering (Property 8)
    - **Property 8: Document search filters correctly**
    - **Validates: Requirements 4.2**
    - For any query string, `searchDocs(query)` returns only docs whose filename contains the query (case-insensitive)
  - [ ]* 3.5 Write property test for delete removes from all stores (Property 9)
    - **Property 9: Delete removes from all stores**
    - **Validates: Requirements 4.3**
    - After `deleteDoc(id)`, SQLite returns null for that id and LanceDB returns zero results for that `docId`
  - [ ]* 3.6 Write property test for re-index idempotency (Property 10)
    - **Property 10: Re-index is idempotent**
    - **Validates: Requirements 4.4**
    - After `reindexDoc(id)`, `status = 'indexed'` and `chunk_count` equals chunks from current file content; old vectors replaced
  - [ ]* 3.7 Write property test for RAG retrieval top-K (Property 12)
    - **Property 12: RAG retrieval returns at most top-K chunks**
    - **Validates: Requirements 5.1**
    - `retrieve(query, 5)` returns ≤ 5 chunks, all with score ≥ 0.5
  - [ ]* 3.8 Write property test for retrieved chunk metadata completeness (Property 14)
    - **Property 14: Retrieved chunk metadata is complete**
    - **Validates: Requirements 5.6**
    - Every chunk from `retrieve` has a non-empty `source` field and a numeric `chunkIndex` in metadata

- [x] 4. Backend — knowledge router and server registration
  - [x] 4.1 Create `server/src/domain/knowledge/knowledge.router.ts` with all six routes from the design
    - `POST /upload`: multer middleware (50 MB limit, temp disk storage), call `knowledgeService.indexFile` async (respond 202 immediately, index in background)
    - `GET /list`: `knowledgeService.listDocs()`
    - `GET /search?q=`: `knowledgeService.searchDocs(q)`
    - `DELETE /:id`: `knowledgeService.deleteDoc(id)`
    - `POST /:id/reindex`: `knowledgeService.reindexDoc(id)`
    - `POST /reindex-all`: `knowledgeService.reindexAll()`
    - Client-side extension check before multer; return HTTP 415 for unsupported types
    - _Requirements: 3.1, 3.6, 3.7, 4.3, 4.4, 7.3_
  - [x] 4.2 Register knowledge router in `server/src/index.ts` under `/api/knowledge`
    - Add Ollama health check on startup: `GET {ollama_base_url}/api/tags` every 30 s; emit non-blocking warning if unreachable
    - _Requirements: 7.4, 8.3_

- [x] 5. Checkpoint — backend knowledge domain complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Backend — RAG integration in chat service
  - [x] 6.1 Modify `server/src/domain/chat/chat.service.ts` to extend `streamChat` with `ragOptions?: { enabled: boolean; sessionId: string }`
    - If `ragOptions.enabled`: call `knowledgeService.retrieve(userMessage, 5)`, wrap in try/catch (degrade gracefully on failure with `citations: []`)
    - Inject retrieved chunks as a `SystemMessage` before the conversation messages
    - Deduplicate citations using `Set<string>` keyed on filename
    - Return `{ citations: Citation[] }` from `streamChat`
    - _Requirements: 5.1, 5.3, 5.4, 5.5, 6.1, 6.4, 6.5_
  - [x] 6.2 Modify `server/src/domain/chat/chat.router.ts` to accept `useRag?: boolean` and `sessionId?: string` in request body
    - Pass `ragOptions` to `streamChat`
    - Include `citations` in the `done` SSE event: `send('done', { citations })`
    - _Requirements: 5.2, 6.1_
  - [ ]* 6.3 Write property test for RAG context injection control (Property 13)
    - **Property 13: RAG context injection is controlled by the enabled flag**
    - **Validates: Requirements 5.3, 5.4, 5.5**
    - When `useRag=true` and chunks retrieved: message array contains `SystemMessage` before first `HumanMessage`
    - When `useRag=false` or no chunks above threshold: no RAG `SystemMessage` in array
  - [ ]* 6.4 Write property test for citation deduplication (Property 15)
    - **Property 15: Citations are deduplicated**
    - **Validates: Requirements 6.4**
    - For any chunks where multiple originate from the same document, `citations` array contains that document at most once
  - [ ]* 6.5 Write property test for no citations when RAG not used (Property 16)
    - **Property 16: No citations when RAG not used**
    - **Validates: Requirements 6.5**
    - When RAG disabled or no chunks above threshold, `citations` array in `done` event is empty

- [ ] 7. Backend — settings properties
  - [ ]* 7.1 Write property test for settings round-trip (Property 2)
    - **Property 2: Settings round-trip**
    - **Validates: Requirements 2.1, 7.1, 7.2**
    - For any valid string value written to `global_hotkey`, `embedding_model`, `ollama_base_url`, or `rag_enabled`, reading it back returns the exact same string
  - [ ]* 7.2 Write property test for table initialization idempotency (Property 17)
    - **Property 17: Table initialization is idempotent**
    - **Validates: Requirements 8.3**
    - Calling the `knowledge_docs` table init routine N times produces identical schema with no errors
  - [ ]* 7.3 Write property test for session deletion preserving knowledge data (Property 18)
    - **Property 18: Session deletion preserves knowledge data**
    - **Validates: Requirements 8.4**
    - After deleting any session, `knowledge_docs` row count and LanceDB vector count remain unchanged

- [x] 8. Tauri layer — global shortcut plugin
  - [x] 8.1 Add `tauri-plugin-global-shortcut` init to `src-tauri/src/lib.rs`
    - Call `.plugin(tauri_plugin_global_shortcut::Builder::new().build())` in the builder chain
    - _Requirements: 1.1_
  - [x] 8.2 Add required permissions to `src-tauri/capabilities/default.json`
    - Add `global-shortcut:allow-register`, `global-shortcut:allow-is-registered`, `global-shortcut:allow-unregister`, `global-shortcut:allow-unregister-all`
    - _Requirements: 1.1, 2.2_

- [x] 9. Frontend — types and store updates
  - [x] 9.1 Update `src/types.ts` to add `KnowledgeDoc`, `Citation` interfaces and extend `Session` with `useRag: boolean`
    - _Requirements: 4.1, 6.1, 8.1_
  - [x] 9.2 Update `src/stores/uiStore.ts` to add `knowledgeModalOpen: boolean`, `openKnowledgeModal()`, `closeKnowledgeModal()`
    - _Requirements: 4.1_
  - [x] 9.3 Create `src/stores/knowledgeStore.ts` with full Zustand store
    - State: `docs`, `isUploading`, `uploadProgress`, `ragEnabled`
    - Actions: `loadDocs`, `uploadFiles`, `deleteDoc`, `reindexDoc`, `reindexAll`, `setRagEnabled`
    - Polling: `startPolling` / `stopPolling` with exponential backoff (2 s → 4 s → 8 s max) while any doc is `indexing`
    - Client-side file validation in `uploadFiles`: reject files > 50 MB or unsupported extension before fetch
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.10, 4.7_
  - [x] 9.4 Update `src/stores/sessionStore.ts`
    - Add `isSearchingKnowledge: boolean` state (set true when RAG retrieval takes > 800 ms)
    - Add `citations: Record<string, Citation[]>` (messageId → citations)
    - Add `toggleSessionRag(id: string)` action
    - Pass `useRag` and `sessionId` in chat request body
    - Parse `citations` from `done` SSE event and store in `citations` map
    - _Requirements: 4.8, 5.2, 5.5, 6.1_

- [x] 10. Frontend — global hotkey registration
  - [x] 10.1 Update `src/App.tsx` to register the global hotkey on mount via `useEffect`
    - Read `global_hotkey` setting from `GET /api/settings/global_hotkey`
    - Register via `@tauri-apps/plugin-global-shortcut`; on trigger: `getCurrent().show()` → `setFocus()` → dispatch focus event to `InputArea`
    - On registration failure: show toast "快捷键注册失败，已自动禁用" and call `settingService.set('global_hotkey', '-disabled')`
    - Skip registration if value is empty string or `-disabled`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.4_
  - [ ]* 10.2 Write property test for disable hotkey clears registration (Property 1)
    - **Property 1: Disable hotkey clears registration**
    - **Validates: Requirements 1.6**
    - For any value that is `""` or `"-disabled"`, after saving, no active global shortcut should be registered
  - [ ]* 10.3 Write property test for invalid hotkey rejection (Property 3)
    - **Property 3: Invalid hotkey is rejected and previous value is preserved**
    - **Validates: Requirements 2.3**
    - For any invalid hotkey string, the save attempt returns an error and the previously stored value remains unchanged

- [ ] 11. Checkpoint — backend and Tauri layer complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 12. Frontend — Knowledge UI components
  - [x] 12.1 Create `src/components/Knowledge/UploadZone.tsx`
    - Drag-and-drop area accepting `.pdf,.docx,.txt,.md`
    - Show "单个文件不超过 50MB" hint before file selection
    - Client-side validation (size and extension) with inline error display — no network request on invalid files
    - Per-file progress bars during upload using `uploadProgress` from `knowledgeStore`
    - Batch upload support
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.6, 3.7_
  - [x] 12.2 Create `src/components/Knowledge/DocList.tsx`
    - Table with columns: filename, file size, chunk count, status badge, created_at, actions (delete, reindex)
    - Status `failed`: show tooltip with `errorMessage` and a "重新选择文件" button to update `filePath`
    - Status `indexing`: show "正在索引中..." badge
    - _Requirements: 4.1, 4.2, 4.6_
  - [x] 12.3 Create `src/components/Knowledge/KnowledgeModal.tsx`
    - Tabbed modal: document list tab (DocList), upload tab (UploadZone), settings tab
    - Settings tab: embedding model input, Ollama base URL input, global RAG toggle, "全部重新索引" button
    - Show warning when embedding model changes: "更改嵌入模型后，需重新索引所有文档"
    - Trigger `knowledgeStore.startPolling()` on open, `stopPolling()` on close
    - _Requirements: 4.7, 7.1, 7.2, 7.3, 7.4_
  - [ ]* 12.4 Write property test for document list renders all required fields (Property 7)
    - **Property 7: Document list renders all required fields**
    - **Validates: Requirements 4.1**
    - For any array of `KnowledgeDoc` objects, rendered `DocList` contains each doc's filename, file size, chunk count, status, and `createdAt`
  - [ ]* 12.5 Write property test for failed status shows error message (Property 11)
    - **Property 11: Failed status shows error message**
    - **Validates: Requirements 4.6**
    - For any `KnowledgeDoc` with `status = 'failed'` and non-null `errorMessage`, the rendered row displays `errorMessage` in a tooltip or detail element

- [x] 13. Frontend — CitationBlock component
  - [x] 13.1 Create `src/components/Chat/CitationBlock.tsx`
    - Collapsible block below assistant messages that used RAG (default expanded)
    - Each citation renders as `[来源N: filename - 第X页]`
    - Click-to-expand inline preview showing chunk text
    - Copy button for chunk text
    - Optional "打开原文件" link via Tauri `opener` plugin when `page` is non-null
    - _Requirements: 6.1, 6.2, 6.3_
  - [x] 13.2 Wire `CitationBlock` into `MessageItem` component
    - Render `CitationBlock` below assistant message content when `citations[messageId]` is non-empty
    - Show "正在搜索知识库..." indicator in `InputArea` or message area when `isSearchingKnowledge` is true
    - _Requirements: 5.2, 6.1, 6.2, 6.3_

- [x] 14. Frontend — per-session RAG toggle in UI
  - Add a RAG toggle button to the chat header or session settings area
  - Call `sessionStore.toggleSessionRag(sessionId)` on click
  - Show current RAG state visually (enabled/disabled indicator)
  - _Requirements: 4.8_

- [x] 15. Final checkpoint — full integration complete
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP
- Each task references specific requirements for traceability
- Property tests use `fast-check` with `{ numRuns: 100 }` and mock Ollama via `nock`
- Polling uses exponential backoff: 2 s → 4 s → 8 s max while any doc is `indexing`
- LanceDB writes are serialized through `p-queue` (concurrency 3) to prevent lock contention
- Migration guard for `sessions.use_rag` ensures idempotent startup
