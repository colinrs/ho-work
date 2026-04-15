# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Desktop AI Agent — a Tauri v2 desktop application with a React 19 frontend, a Node.js Express sidecar backend (DDD architecture), and local SQLite + LanceDB persistence.

## Commands

```bash
# Install all dependencies
make install

# Start development (server + Tauri window concurrently)
make dev

# Start backend only (for API debugging)
make dev-server

# Build production installer
make build

# Clean build artifacts
make clean

# Run backend property-based tests
cd server && npm test
```

The backend (`server/`) runs with `tsx watch` on port `127.0.0.1:3001`. The frontend is served by Vite and embedded in the Tauri window.

## Architecture

### 3-Tier Structure

```
React 19 Frontend (Vite)         → src/
Node.js Express Backend (DDD)    → server/src/
Tauri v2 Rust layer              → src-tauri/
```

Frontend communicates with the backend exclusively over HTTP/SSE to `http://127.0.0.1:3001/api` (defined in `src/config.ts`). The backend never exposes to external networks.

### Frontend

- **State**: Zustand stores in `src/stores/` — `sessionStore.ts` is the primary store handling chat, messages, and streaming
- **Types**: All shared types live in `src/types.ts` (Session, Message, ModelConfig, Tool, ToolExecution, KnowledgeDoc, etc.)
- **Streaming**: Chat responses use SSE via `ReadableStream` — events are `chunk`, `done`, and `error`; parsed in `sessionStore.sendMessage()`
- **No barrel files**: Components are imported directly by path, not via index re-exports
- **Tool confirmation flow**: After a tool call the LLM pauses; `sessionStore.resumeAfterToolResult()` continues the agent loop after user confirms/denies

### Backend

- **DDD layout**: Each domain under `server/src/domain/<name>/` has `entity.ts`, `repository.ts`, `service.ts`, `router.ts`
- **Database**: `better-sqlite3` sync API (no ORM) — schema initialized with migration guards in `server/src/shared/db.ts`
- **Encryption**: API keys are AES-256-GCM encrypted before storage via `server/src/shared/crypto.ts` (`encrypt`/`decrypt`)
- **SSE cleanup**: All SSE routes abort the LangChain stream on `res.on('close')` to prevent resource leaks
- **Tool execution**: `chat.service.ts` uses LangChain `bindTools()` and runs a manual tool-call loop; sensitive operations require user confirmation tracked in `execution.service.ts`
- **RAG**: `knowledge.service.ts` indexes documents into LanceDB via `server/src/shared/vector-store/lancedb.ts`; embeddings use HuggingFace `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (ONNX, downloaded on first use)

### Data Storage

Defaults to `~/.ai-agent/`; override with `DATA_DIR` env var.

- `agent.db` — SQLite (sessions, messages, configs, tools, executions, settings, FTS5 index)
- `knowledge.lance` — LanceDB vector store
- `models/` — cached ONNX embedding models

Key tables: `sessions`, `messages` (FK → sessions CASCADE), `model_configs` (encrypted `api_key`), `knowledge_docs`, `tools`, `tool_executions`, `app_settings` (KV), `messages_fts` (FTS5).

### Adding a New Feature (typical flow)

1. Add/update types in `src/types.ts`
2. Add domain files in `server/src/domain/<name>/` and register the router in `server/src/index.ts`
3. Add a Zustand action in the relevant store under `src/stores/`
4. Build UI in `src/components/`

## Key Conventions

- API keys are encrypted at rest; the frontend sends the decrypted key directly to `/api/chat/stream` — transmission is localhost-only
- `ENCRYPTION_KEY` env var must be set to a 32-byte random value before production distribution (defaults to a hardcoded fallback)
- LangChain `ChatOpenAI` is used with `configuration.baseURL` to support any OpenAI-compatible endpoint
- Error codes: `401` → invalid API key, `429` → rate limit exceeded
- Tool sensitivity levels: `read`, `write`, `execute` — `write` and `execute` require explicit user confirmation
