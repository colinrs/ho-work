# Requirements Document

## Introduction

This feature adds two capabilities to the Desktop AI Agent:

1. **Global Hotkey Activation** — A system-wide keyboard shortcut (default Cmd/Ctrl+Shift+A, user-configurable) that wakes the main application window and focuses the chat input box, regardless of which application is currently in focus.

2. **Local Knowledge Base RAG** — Users can upload local documents (PDF, .docx, .txt, .md) into a knowledge base. During chat, the system automatically retrieves relevant document chunks and injects them as context into the LLM prompt. Responses include clickable source citations showing the originating filename and a snippet preview.

## Glossary

- **App**: The Desktop AI Agent Tauri v2 application.
- **Hotkey_Manager**: The Tauri plugin component responsible for registering and handling global keyboard shortcuts.
- **Knowledge_Service**: The backend Express service responsible for document ingestion, chunking, embedding, and vector search.
- **Vector_Store**: The LanceDB-backed local vector database that stores document embeddings.
- **Embedder**: The Ollama embedding model (nomic-embed-text or bge-m3) used to produce vector representations of text chunks.
- **RAG_Pipeline**: The retrieval-augmented generation pipeline that retrieves relevant chunks and injects them into the LLM prompt.
- **Chat_Service**: The existing backend Express service that handles SSE streaming chat with the LLM.
- **Knowledge_UI**: The frontend knowledge base management page.
- **Citation**: A reference to a source document chunk, displayed as [来源N] in the chat response.
- **Chunk**: A fixed-size text segment produced by splitting a document during ingestion.
- **Session**: An existing chat conversation entity in the App.
- **Setting_Service**: The existing backend KV settings service.

---

## Requirements

### Requirement 1: Global Hotkey Registration

**User Story:** As a user, I want to activate the App with a keyboard shortcut from anywhere on my desktop, so that I can quickly start chatting without switching windows manually.

#### Acceptance Criteria

1. THE Hotkey_Manager SHALL register a global keyboard shortcut at application startup.
2. WHEN the global shortcut is triggered, THE Hotkey_Manager SHALL bring the App window to the foreground and focus the chat input box.
3. THE App SHALL use Cmd+Shift+A on macOS and Ctrl+Shift+A on Windows/Linux as the default shortcut.
4. IF the default shortcut conflicts with an existing system shortcut, THEN THE Hotkey_Manager SHALL log the registration failure, leave the shortcut unregistered, and THE App SHALL display a toast notification "快捷键注册失败，已自动禁用" so the user is aware.
5. WHEN the App window is already in the foreground, WHEN the global shortcut is triggered, THE Hotkey_Manager SHALL focus the chat input box without hiding or minimizing the window.
6. WHERE the user sets the hotkey value to an empty string or the special value "-disabled", THE Hotkey_Manager SHALL unregister any active global shortcut and leave the hotkey inactive.

---

### Requirement 2: Hotkey Customization

**User Story:** As a user, I want to customize the global hotkey, so that I can resolve conflicts with other applications I use.

#### Acceptance Criteria

1. THE Setting_Service SHALL persist the user-configured hotkey string under the key `global_hotkey`.
2. WHEN the user saves a new hotkey in settings, THE Hotkey_Manager SHALL unregister the previous shortcut and register the new one within 500ms.
3. IF the user-configured hotkey string is invalid or already registered by another application, THEN THE App SHALL display an error message, retain the previous valid hotkey, and THE settings page input field SHALL display the current actual registration status ("已注册" in green / "冲突" in red).
4. WHEN the App restarts, THE Hotkey_Manager SHALL read the `global_hotkey` setting and register the stored shortcut.

---

### Requirement 3: Document Upload and Ingestion

**User Story:** As a user, I want to upload local documents into a knowledge base, so that the AI can answer questions based on my own files.

#### Acceptance Criteria

1. THE Knowledge_UI SHALL accept file uploads via drag-and-drop and file picker for PDF, .docx, .txt, and .md file types.
2. THE Knowledge_UI SHALL support batch upload, allowing the user to select multiple files at once.
3. THE Knowledge_UI SHALL display a hint "单个文件不超过 50MB" in the upload area before any file is selected.
4. WHEN a file upload is in progress, THE Knowledge_UI SHALL display a progress bar showing the upload progress for each file.
5. WHEN a supported file is uploaded, THE Knowledge_Service SHALL parse the file content into plain text.
6. WHEN a file larger than 50 MB is uploaded, THE Knowledge_Service SHALL reject the upload and return a descriptive error message.
7. IF an unsupported file type is uploaded, THEN THE Knowledge_Service SHALL reject the upload and return a descriptive error message.
8. WHEN file content is extracted, THE Knowledge_Service SHALL split the content into Chunks of approximately 800–1200 characters with a 200-character overlap.
9. WHEN Chunks are produced, THE Knowledge_Service SHALL call the Embedder to generate a vector for each Chunk and store the vectors in the Vector_Store.
10. WHEN ingestion begins, THE Knowledge_UI SHALL immediately display "正在索引中..." status for the document and update the status via polling or SSE as ingestion progresses.
11. WHEN ingestion completes, THE Knowledge_Service SHALL record the document metadata (filename, file size, chunk count, embedding_model, created_at) in the SQLite database.
12. WHEN ingestion completes, THE Knowledge_UI SHALL update the document status to "indexed".
13. IF the Embedder is unreachable during ingestion, THEN THE Knowledge_Service SHALL mark the document status as "failed" and return a descriptive error.

---

### Requirement 4: Document Management

**User Story:** As a user, I want to manage my knowledge base documents, so that I can keep the knowledge base up to date.

#### Acceptance Criteria

1. THE Knowledge_UI SHALL display a list of all ingested documents showing filename, file size, chunk count, status, created_at, and last_used_at (or reference count for future analytics).
2. THE Knowledge_UI SHALL provide a search input to filter documents by filename or content keyword using fuzzy matching.
3. WHEN the user deletes a document, THE Knowledge_Service SHALL remove all associated Chunks from the Vector_Store and delete the document record from SQLite.
4. WHEN the user triggers re-index on a document, THE Knowledge_Service SHALL delete existing Chunks for that document, re-parse the file, re-embed, and re-store the Chunks. Note: a future "incremental indexing" option (processing only modified sections) may be added.
5. IF a document file is no longer accessible during re-index, THEN THE Knowledge_Service SHALL mark the document status as "failed" and return a descriptive error.
6. WHEN a document has "failed" status, THE Knowledge_UI SHALL display a tooltip or detail message explaining the failure reason (e.g., "文件路径已失效，请检查文件是否存在").
7. THE Knowledge_UI SHALL provide a global toggle to enable or disable RAG retrieval for all sessions.
8. THE Knowledge_UI SHALL provide a per-session toggle to enable or disable RAG retrieval for a specific Session.

---

### Requirement 5: RAG Retrieval During Chat

**User Story:** As a user, I want the AI to automatically retrieve relevant knowledge base content when I chat, so that I get answers grounded in my own documents.

#### Acceptance Criteria

1. WHILE RAG is enabled globally and for the current Session, WHEN the user sends a message, THE RAG_Pipeline SHALL query the Vector_Store with the user message and retrieve the top-5 most relevant Chunks.
2. WHEN the RAG_Pipeline is querying the Vector_Store, THE App SHALL display a "正在搜索知识库..." indicator in the chat UI.
3. WHEN relevant Chunks are retrieved, THE RAG_Pipeline SHALL inject the Chunks as a system context block into the LLM prompt before the user message.
4. WHEN no relevant Chunks are found above a cosine similarity threshold of 0.5 (hardcoded for now; configurable in future settings), THE RAG_Pipeline SHALL send the user message to the LLM without additional context.
5. WHILE RAG is disabled globally or for the current Session, THE Chat_Service SHALL send messages to the LLM without RAG context injection.
6. THE RAG_Pipeline SHALL include the source document filename and Chunk index in the metadata of each retrieved Chunk.

---

### Requirement 6: Source Citations in Chat Responses

**User Story:** As a user, I want to see which documents the AI used to answer my question, so that I can verify the information and read the original source.

#### Acceptance Criteria

1. WHEN the Chat_Service streams a response that used RAG context, THE Chat_Service SHALL append a citations block after the streamed content listing each source as [来源N: filename - 第X页] (page number or paragraph position included where supported by the file loader).
2. WHEN the user clicks a Citation in the chat UI, THE App SHALL display an inline preview panel showing the Chunk text, the source filename, and a one-click copy button for the Chunk text.
3. THE citations block SHALL support collapse and expand (default expanded; the user can click to collapse) to avoid occupying excessive screen space.
4. THE Chat_Service SHALL deduplicate Citations so that the same document does not appear more than once in the citations block for a single response.
5. WHEN no RAG context was used for a response, THE Chat_Service SHALL omit the citations block entirely.

---

### Requirement 7: Embedding Model Configuration

**User Story:** As a user, I want to configure which embedding model is used, so that I can choose the model that best fits my hardware and accuracy needs.

#### Acceptance Criteria

1. THE Setting_Service SHALL persist the embedding model name under the key `embedding_model`, with a default value of `bge-m3`.
2. THE Setting_Service SHALL persist the Ollama base URL under the key `ollama_base_url`, with a default value of `http://127.0.0.1:11434`.
3. WHEN the user changes the embedding model in settings, THE Knowledge_UI SHALL display a warning that existing indexed documents must be re-indexed to use the new model, and SHALL provide a one-click "全部重新索引" button to re-index all documents with the new model.
4. IF the configured Embedder endpoint is unreachable when the App starts, THEN THE App SHALL display a non-blocking warning notification indicating that RAG features are unavailable.

---

### Requirement 8: Data Persistence and Schema

**User Story:** As a developer, I want a well-defined database schema for knowledge base data, so that the feature integrates cleanly with the existing SQLite database.

#### Acceptance Criteria

1. THE App SHALL create a `knowledge_docs` table in SQLite with columns: id, filename, file_path, file_size, chunk_count, status, embedding_model, created_at, updated_at.
2. THE App SHALL store LanceDB vector data at `~/.ai-agent/knowledge.lance`, co-located with the existing SQLite file.
3. WHEN the App starts, THE Knowledge_Service SHALL initialize the `knowledge_docs` table if it does not exist.
4. WHEN a Session is deleted, THE App SHALL preserve knowledge base documents and their vectors, as knowledge base data is global and not session-scoped.
