# Architecture

## System Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                          Tauri v2 Desktop Shell                     │
│                                                                     │
│  ┌──────────────────────────────┐   ┌────────────────────────────┐  │
│  │   React 19 Frontend (Vite)   │   │  Express Sidecar Backend   │  │
│  │                              │   │  (DDD, Node.js + tsx)      │  │
│  │  src/                        │   │  server/src/               │  │
│  │  ├── components/             │   │  ├── domain/               │  │
│  │  ├── stores/ (Zustand)       │◄──┼──│── shared/               │  │
│  │  ├── types.ts                │   │  └── index.ts              │  │
│  │  └── config.ts               │   │                            │  │
│  └──────────────────────────────┘   └────────────────────────────┘  │
│        HTTP + SSE (localhost:3001)          │                        │
│                                             ▼                        │
│                               ┌────────────────────────┐            │
│                               │   ~/.ai-agent/         │            │
│                               │   ├── agent.db (SQLite)│            │
│                               │   ├── knowledge.lance/ │            │
│                               │   └── models/ (ONNX)   │            │
│                               └────────────────────────┘            │
└─────────────────────────────────────────────────────────────────────┘
```

The frontend communicates **exclusively** over HTTP/SSE to `http://127.0.0.1:3001/api`. The backend never binds to a public interface — all traffic is loopback-only.

---

## Frontend Architecture

### State Management

All state is managed via Zustand stores in `src/stores/`:

| Store | Responsibility |
|---|---|
| `sessionStore.ts` | Primary store: sessions, messages, SSE streaming, tool-call loop |
| `configStore.ts` | Model configurations |
| `knowledgeStore.ts` | RAG document list and upload status |
| `executionStore.ts` | Tool execution records and pending confirmations |
| `workflowStore.ts` | Workflow CRUD and real-time status |
| `skillStore.ts` | Skill (slash command) management |
| `folderStore.ts` | Session folder hierarchy |
| `sandboxStore.ts` | Sandbox file/domain/app permissions |
| `searchStore.ts` | Full-text search results |
| `draftStore.ts` | Per-session composer drafts |
| `artifactStore.ts` | Rendered artifact tracking |
| `uiStore.ts` | Transient UI state (sidebar collapse, panel selection) |
| `floatStore.ts` | Floating window state |
| `subscriptionStore.ts` | Subscription level and daily limits |

### SSE Streaming Flow

```
sendMessage()
    │
    ├── POST /api/chat/stream  (SSE)
    │         │
    │         ├── event: memory_used  → store usedMemories
    │         ├── event: chunk        → append to streamingContent
    │         ├── event: tool_call    → display pending tool call
    │         ├── event: tool_result  → display tool result
    │         ├── event: confirmation_required → pause; show confirm dialog
    │         ├── event: rag_timeout  → show warning banner
    │         ├── event: error        → mark message as error
    │         └── event: done         → save message, clear streaming state
    │
    └── resumeAfterToolResult()  (called after user confirms/denies a tool)
            └── POST /api/chat/stream  (continues with tool result injected)
```

---

## Backend Architecture

### Domain-Driven Design Layout

Each domain under `server/src/domain/<name>/` contains:

```
<name>/
  <name>.entity.ts       — TypeScript types / interfaces for this domain
  <name>.repository.ts   — SQLite queries (synchronous better-sqlite3)
  <name>.service.ts      — Business logic
  <name>.router.ts       — Express router (HTTP handler)
```

### Domain Map

```
domain/
  chat/           Chat streaming, slash commands, memory injection, tool routing
  session/        Session CRUD and folder assignment
  message/        Message persistence per session
  config/         Model configurations (API key encrypted at rest)
  setting/        KV app settings (app_settings table)
  folder/         Session folder hierarchy
  draft/          Per-session composer drafts
  search/         FTS5 full-text search over messages
  knowledge/      RAG document indexing and retrieval
  tool/           Tool registry (builtin + user-defined)
  execution/      Tool execution lifecycle and user confirmation gate
  sandbox/        File/domain/app permission enforcement
  memory/         Long-term memory store and extraction pipeline
  mcp/            MCP (Model Context Protocol) server management
  skill/          Skill (reusable prompt+tool bundles) marketplace
  agent/          Named AI agents with persona prompts
  workflow/       DAG-based workflow engine and planner
  trigger/        Cron and file-event triggers for workflows
  subscription/   License and daily usage tracking
  data/           Import/export (JSON + Markdown)
  notification/   Desktop push notifications for workflow events
  web-search/     Web search integration (Tavily)
  browser/        Browser automation service
  system-prompt/  Session/folder/global system prompt injection
  copilot/        Copilot service
  file-system/    File system operations service
```

### Shared Utilities

```
shared/
  db.ts                  SQLite connection + migration runner (22 migrations)
  crypto.ts              AES-256-GCM encrypt/decrypt for API keys
  llm.ts                 LangChain ChatOpenAI factory
  embeddings.ts          HuggingFace ONNX embedding pipeline
  debug-logger.ts        Debug logging utility
  vector-store/
    lancedb.ts           LanceDB vector store adapter
    memory-store.ts      In-memory vector store (testing)
```

---

## Chat Service — Tool-Call Loop

```
streamChatWithTools()
    │
    ├── Build LangChain ChatOpenAI with bindTools(allTools)
    │
    ├── Stream first LLM response
    │         │
    │         ├── No tool_calls → emit chunks → done
    │         │
    │         └── tool_calls present:
    │               │
    │               ├── For each tool call:
    │               │     ├── sensitivity == 'read'    → auto-execute
    │               │     ├── sensitivity == 'write'   → await user confirm
    │               │     └── sensitivity == 'execute' → await user confirm
    │               │
    │               └── Re-invoke LLM with tool results → loop
    │
    └── RAG: if useRag=true, retrieve relevant chunks before LLM call
              └── Inject as system context; return citations on done
```

---

## Database Schema

```
sessions          id, title, config_id, folder_id, system_prompt, use_rag, created_at, updated_at
messages          id, session_id→sessions, role, content, is_error, created_at
model_configs     id, name, api_key(encrypted), base_url, model, max_tokens, temperature, is_default
app_settings      key, value  (KV store)
folders           id, name, parent_id→folders, icon, default_config_id, default_system_prompt, sort_order
drafts            session_id→sessions, content, updated_at
tools             id, name, description, schema_json, is_builtin, sensitivity(read/write/execute)
tool_executions   id, session_id→sessions, tool_name, parameters_json, result_status, error_message, duration_ms
workflows         id, name, graph_json, status, checkpoint_json
workflow_templates id, name, description, graph_json, folder_id→folders
workflow_logs     id, workflow_id→workflows, node_id, status, input_json, output_json, error_message
agents            id, name, persona_prompt, tools, is_builtin
memories          id, content, category(preference/fact/habit/task_pattern), source_session_id, last_accessed_at
triggers          id, name, type(cron/file_event), config, workflow_template_id, enabled, last_run_at, next_run_at
mcp_servers       id, name, type(stdio/http), command, args, env, url, headers, enabled, status, discovered_tools
skills            id, name, description, trigger_command, persona_prompt, tools, default_params, source, category, tags, example_inputs
knowledge_docs    id, filename, file_path, file_size, chunk_count, status, embedding_model, error_message
messages_fts      (FTS5 virtual table — mirrors messages.content)
schema_migrations version, applied_at
```

---

## Security Model

| Concern | Implementation |
|---|---|
| API key storage | AES-256-GCM encrypted (`ENCRYPTION_KEY` env var); decrypted only in memory |
| Network exposure | Backend binds to `127.0.0.1` only; Tauri CORS allows only `tauri://localhost` and `http://localhost:1420` |
| Tool confirmation | `write` and `execute` sensitivity tools require explicit user approval before execution |
| Sandbox paths | Working directory must be absolute; path traversal attempts are rejected |
| MCP scanning | `scanForDangerousOps` checks imported MCP server commands before enabling |
| Attachment handling | Text attachments injected into message context; images passed as base64 to vision-capable models |
