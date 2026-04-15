# Architecture Overview

Desktop AI Agent — a Tauri v2 desktop application with a React 19 frontend, a Node.js Express sidecar backend (DDD), and local SQLite + LanceDB persistence.

---

## 1. High-Level System Diagram

```mermaid
graph TB
    subgraph Tauri["Tauri v2 Shell (Rust)"]
        Tray[System Tray]
        Hotkey[Global Shortcuts]
        EventBus[Event Bus]
    end

    subgraph Frontend["Frontend — React 19 / Vite (src/)"]
        App[App.tsx]
        Float[Float Window\nsrc/float/]
        Stores[Zustand Stores]
        Components[UI Components]
    end

    subgraph Backend["Backend — Node.js Express (server/src/)"]
        Router[Express Routers]
        Domains[Domain Services]
        Shared[Shared Utilities]
    end

    subgraph Storage["Local Storage (~/.ai-agent/)"]
        SQLite[(agent.db\nSQLite)]
        Lance[(knowledge.lance\nLanceDB)]
        Models[models/\nONNX Cache]
    end

    subgraph External["External"]
        LLM[LLM APIs\nOpenAI-compatible]
        WebSearch[Web Search\nTavily / SerpAPI]
        MCP[MCP Servers]
    end

    Tauri -->|wraps| Frontend
    EventBus -->|float:open-in-main\nhotkey-conflict\nwindow-close-requested| App
    Hotkey --> EventBus
    Tray --> EventBus

    Frontend -->|HTTP + SSE\nhttp://127.0.0.1:3001/api| Backend
    Float -->|HTTP + SSE| Backend

    Backend --> Storage
    Backend -->|LangChain ChatOpenAI| LLM
    Backend -->|HTTP| WebSearch
    Backend -->|stdio / SSE| MCP
```

---

## 2. Frontend Architecture

### Application Shell

```
src/
├── App.tsx                  # Root — mounts LeftSidebar, ChatWindow / SettingsPage, ArtifactSidebar
├── main.tsx                 # Vite entry for main window
├── config.ts                # API_BASE = http://127.0.0.1:3001/api
├── types.ts                 # All shared TypeScript types
├── float/                   # Floating mini-window (separate Vite entry)
│   ├── main.tsx
│   └── FloatApp.tsx
├── stores/                  # Zustand state management
├── components/              # UI component tree
├── hooks/                   # Custom React hooks
└── utils/                   # Pure utility functions
```

### Zustand Stores

```mermaid
graph LR
    sessionStore["sessionStore\n(primary: chat, messages, streaming)"]
    configStore["configStore\n(model configs, API keys)"]
    uiStore["uiStore\n(theme, current view, sidebar state)"]
    executionStore["executionStore\n(tool confirmations, abort)"]
    knowledgeStore["knowledgeStore\n(RAG docs)"]
    workflowStore["workflowStore\n(workflow runs)"]
    skillStore["skillStore\n(skills, command triggers)"]
    folderStore["folderStore\n(session tree)"]
    draftStore["draftStore\n(unsent input)"]
    artifactStore["artifactStore\n(generated files)"]
    sandboxStore["sandboxStore\n(code sandbox settings)"]
    searchStore["searchStore\n(FTS results)"]
    floatStore["floatStore\n(float window state)"]
    subscriptionStore["subscriptionStore\n(license tier)"]
```

### Component Tree

```
LeftSidebar
├── UnifiedHeader           (model selector, actions)
├── Sidebar
│   ├── FolderItem          (recursive folder tree)
│   └── SessionItem         (individual chat sessions)
└── SearchBox / SearchResultItem

ChatWindow
├── SystemPromptPanel
├── MessageList
│   ├── MessageItem
│   │   ├── ThinkingBlock   (extended thinking display)
│   │   ├── CitationBlock   (RAG source citations)
│   │   └── ExecutionEntry  (tool call result)
│   └── StreamingMessage    (live SSE output)
├── Composer / InputArea
│   ├── CommandMenu         (/skill triggers)
│   └── DragDropZone        (image attachments)
└── SelectionToolbar        (text selection actions)

ArtifactSidebar             (write_file output viewer)

SettingsPage
├── ModelSection            (model config CRUD)
├── GeneralSection
├── KnowledgeSection
├── MemorySection
├── WorkflowSection
├── TriggerSection
├── DataSection
├── WorkspaceSection
├── AccountSection
└── AboutSection

Panels (toggled via LeftSidebar icons)
├── SkillLibraryPanel
├── MemoryPanel
├── TriggerPanel
├── WorkflowPanel / WorkflowViewer
└── KnowledgeModal
```

### Streaming Flow

```mermaid
sequenceDiagram
    participant User
    participant Composer
    participant sessionStore
    participant Backend

    User->>Composer: types message, hits send
    Composer->>sessionStore: sendMessage()
    sessionStore->>Backend: POST /api/chat/stream (SSE)
    Backend-->>sessionStore: event: chunk (text delta)
    Backend-->>sessionStore: event: chunk (tool_call)
    sessionStore->>User: renders StreamingMessage live

    alt Tool requires confirmation
        Backend-->>sessionStore: event: chunk (tool_pending)
        sessionStore->>User: ConfirmationDialog
        User->>executionStore: confirm / deny
        executionStore->>sessionStore: resumeAfterToolResult()
        sessionStore->>Backend: POST /api/chat/stream (resume)
    end

    Backend-->>sessionStore: event: done
    sessionStore->>sessionStore: finalize message, save
```

---

## 3. Backend Architecture (DDD)

### Domain Map

Each domain lives under `server/src/domain/<name>/` with four standard layers:

| File | Role |
|---|---|
| `entity.ts` | TypeScript types / value objects for the domain |
| `repository.ts` | Direct SQLite queries via `better-sqlite3` |
| `service.ts` | Business logic, orchestration |
| `router.ts` | Express router — HTTP endpoints |

### Domain Inventory

| Domain | API Prefix | Responsibility |
|---|---|---|
| `session` | `/api/sessions` | Chat session CRUD, folder assignment, system prompts |
| `message` | `/api/messages` | Message persistence, history retrieval |
| `chat` | `/api/chat` | LLM streaming (SSE), RAG injection, tool-call loop |
| `config` | `/api/configs` | Model config CRUD, AES-256-GCM key encryption |
| `setting` | `/api/settings` | App-wide KV settings (theme, hotkeys, permissions) |
| `knowledge` | `/api/knowledge` | Document indexing pipeline, RAG retrieval |
| `folder` | `/api/folders` | Folder tree for session organization |
| `draft` | `/api/drafts` | Per-session unsent input persistence |
| `search` | `/api/search` | Full-text search over messages (FTS5 / LIKE fallback) |
| `tool` | `/api/tools` | Built-in tool registry, custom tool definitions |
| `execution` | `/api/executions` | Tool execution tracking, sensitivity gating |
| `sandbox` | `/api/sandbox` | Code execution sandbox settings |
| `memory` | `/api/memories` | Long-term memory extraction and retrieval |
| `workflow` | `/api/workflows` | Multi-step workflow graph engine |
| `agent` | `/api/agents` | Specialized sub-agents (Search, File, Browser, Summary) |
| `trigger` | `/api/triggers` | Cron and file-event triggers for workflows |
| `mcp` | `/api/mcp` | MCP server lifecycle (stdio + SSE transports) |
| `skill` | `/api/skills` | Skill library, command-trigger matching |
| `subscription` | `/api/subscription` | License tier management |
| `data` | `/api/data` | Data export / import |

### Chat Service — Tool-Call Loop

```mermaid
flowchart TD
    A[POST /api/chat/stream] --> B[Build LangChain messages]
    B --> C{RAG enabled?}
    C -->|yes| D[Retrieve knowledge chunks\n1.5s timeout]
    C -->|no| E[Skip RAG]
    D --> F[Inject system context]
    E --> F
    F --> G[model.bindTools\nstream]
    G --> H{Response type?}
    H -->|text chunk| I[SSE: chunk event]
    H -->|tool_call| J{Sensitivity?}
    J -->|read| K[Auto-execute]
    J -->|write / execute| L[SSE: tool_pending\nAwait confirmation]
    K --> M[Run tool]
    L -->|confirmed| M
    L -->|denied| N[SSE: tool_denied]
    M --> O[Inject ToolMessage]
    O --> G
    H -->|stop| P[SSE: done]
```

### Shared Utilities

```
server/src/shared/
├── db.ts              # better-sqlite3 singleton + all migration guards
├── crypto.ts          # AES-256-GCM encrypt / decrypt for API keys
├── embeddings.ts      # HuggingFace ONNX embeddings (paraphrase-multilingual-MiniLM-L12-v2)
├── debug-logger.ts    # Dev-only debug logging
└── vector-store/
    ├── lancedb.ts     # LanceDB adapter (knowledge RAG)
    └── memory-store.ts
```

---

## 4. Data Layer

### SQLite Schema (`~/.ai-agent/agent.db`)

```
sessions              ─┐
  id, title, config_id  │
  folder_id, use_rag    │
  system_prompt         │
                        │
messages              ──┤ FK → sessions (CASCADE)
  session_id, role      │
  content, is_error     │
                        │
model_configs           │  api_key = AES-256-GCM ciphertext
  name, base_url        │
  model, max_tokens     │
  temperature           │
  is_default            │
                        │
folders               ──┘ self-referencing parent_id
  name, parent_id
  default_config_id
  default_system_prompt

tools                     sensitivity: read | write | execute
tool_executions           FK → sessions (CASCADE)

knowledge_docs            status: pending | indexed | error
workflows                 status: idle | running | paused | completed | failed | cancelled
workflow_templates        FK → folders
workflow_logs             FK → workflows (CASCADE)
agents                    builtin: Search, File, Browser, Summary
memories                  category: preference | fact | habit | task_pattern
triggers                  type: cron | file_event
mcp_servers               type: stdio | sse
skills                    source: user | imported | builtin
drafts                    FK → sessions
app_settings              key-value store
messages_fts              FTS5 virtual table (triggers: INSERT/UPDATE/DELETE)
```

### LanceDB (`~/.ai-agent/knowledge.lance`)

Stores document chunk embeddings (384-dim, `paraphrase-multilingual-MiniLM-L12-v2`). Used exclusively by the knowledge domain for semantic retrieval during RAG.

---

## 5. Tauri Integration

```mermaid
graph LR
    Rust[Rust / src-tauri]
    MainWin[Main Window\nVite:src/main.tsx]
    FloatWin[Float Window\nVite:src/float/main.tsx]

    Rust -->|creates| MainWin
    Rust -->|creates| FloatWin
    Rust -->|emits| float:open-in-main
    Rust -->|emits| hotkey-conflict
    Rust -->|emits| window-close-requested
    MainWin -->|listens| float:open-in-main
    FloatWin -->|Tauri event| Rust
```

- **Global shortcuts** — registered in Rust, conflict notifications sent to React via `hotkey-conflict` event.
- **Float window** — a separate Vite HTML entry (`float/main.tsx`) that communicates with the same backend via HTTP. When the user wants to expand a float conversation, the event `float:open-in-main` triggers `createSessionFromFloat()` in `sessionStore`.
- **System tray** — `window-close-requested` event lets React check the `minimize_to_tray` setting before hiding vs. destroying the window.
- **Emergency abort** — `CmdOrCtrl+Shift+Escape` globally aborts the active session stream and all running workflows.

---

## 6. Security Model

| Concern | Approach |
|---|---|
| API key storage | AES-256-GCM encrypted in SQLite via `ENCRYPTION_KEY` env var (32-byte) |
| API key transmission | Frontend sends decrypted key directly to `/api/chat/stream` — localhost only |
| Tool sensitivity | `read` auto-executes; `write` and `execute` require explicit user confirmation |
| Network exposure | Backend binds to `127.0.0.1:3001` only — never exposed externally |
| External API errors | `401` = invalid key; `429` = rate limit |

---

## 7. Adding a New Feature (Checklist)

1. **Types** — add to `src/types.ts`
2. **Backend domain** — create `server/src/domain/<name>/` with `entity.ts`, `repository.ts`, `service.ts`, `router.ts`
3. **Register router** — `server/src/index.ts`: `app.use('/api/<name>', <name>Router)`
4. **DB migration** — add a migration guard block in `server/src/shared/db.ts`
5. **Zustand store** — add actions in `src/stores/<name>Store.ts`
6. **UI** — build components in `src/components/<Name>/`
7. **Wire up** — import store actions into the relevant component
