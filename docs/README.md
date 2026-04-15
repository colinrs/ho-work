# Desktop AI Agent — Documentation

A Tauri v2 desktop application combining a React 19 frontend with a Node.js Express sidecar backend, local SQLite persistence, and a LanceDB vector store for RAG.

---

## Contents

| Document | Description |
|---|---|
| [Architecture](./architecture.md) | System design, component diagrams, and data flow |
| [API Reference](./api-reference.md) | All HTTP endpoints (concise table format) |
| [API Reference — Detailed](./API.md) | HTTP endpoints with full JSON request/response examples |
| [Developer Guide](./developer-guide.md) | Setup, database schema, conventions, and adding features |
| [User Guide](./USER_GUIDE.md) | End-user guide: configuration, features, and troubleshooting |
| [OpenAPI Spec](./openapi.yaml) | Machine-readable OpenAPI 3.0 specification |

---

## Quick Start

### Prerequisites

- Node.js 20+
- Rust (for Tauri)
- macOS / Windows / Linux

### Install and Run

```bash
# Install all dependencies (root + server)
make install

# Start development (Tauri window + Express sidecar, concurrently)
make dev

# Start backend only (for API debugging at http://127.0.0.1:3001)
make dev-server

# Build production installer
make build

# Clean build artifacts
make clean
```

The Express backend listens on `http://127.0.0.1:3001` (localhost only — never exposed to external networks).

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `DATA_DIR` | `~/.ai-agent` | Root directory for SQLite database, LanceDB vectors, and cached ONNX models |
| `ENCRYPTION_KEY` | Hardcoded fallback | 32-byte random key used for AES-256-GCM encryption of stored API keys. **Must be set before production distribution.** |
| `PORT` | `3001` | Port the Express sidecar listens on |

---

## Data Storage

All persistent data lives under `DATA_DIR` (default `~/.ai-agent/`):

```
~/.ai-agent/
  agent.db          SQLite database (sessions, messages, configs, tools, …)
  knowledge.lance/  LanceDB vector store for RAG document chunks
  models/           Cached ONNX embedding models (downloaded on first use)
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Desktop shell | Tauri v2 (Rust) |
| Frontend | React 19, Vite, Zustand, TypeScript |
| Backend sidecar | Node.js, Express, TypeScript (`tsx watch`) |
| Database | SQLite via `better-sqlite3` (synchronous, no ORM) |
| Vector store | LanceDB |
| Embeddings | HuggingFace `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (ONNX) |
| LLM integration | LangChain (`ChatOpenAI` + `bindTools`) |
| Streaming | SSE (`text/event-stream`) |
