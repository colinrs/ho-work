# User Guide

Desktop AI Agent is a local-first desktop application. All data lives on your machine — no cloud account required.

---

## Table of Contents

1. [First Launch](#1-first-launch)
2. [Configuring a Model](#2-configuring-a-model)
3. [Having a Conversation](#3-having-a-conversation)
4. [Organizing Sessions with Folders](#4-organizing-sessions-with-folders)
5. [Knowledge Base (RAG)](#5-knowledge-base-rag)
6. [Tools & File Operations](#6-tools--file-operations)
7. [Skills — Slash Commands](#7-skills--slash-commands)
8. [Long-Term Memory](#8-long-term-memory)
9. [Workflows](#9-workflows)
10. [Triggers (Scheduled Automation)](#10-triggers-scheduled-automation)
11. [MCP Servers](#11-mcp-servers)
12. [Floating Window](#12-floating-window)
13. [Settings Reference](#13-settings-reference)
14. [Data Export & Import](#14-data-export--import)
15. [Troubleshooting](#15-troubleshooting)

---

## 1. First Launch

When you open the app for the first time the chat area will be empty and you will see a prompt to add a model configuration. You must add at least one model config before sending messages.

Data is stored in `~/.ai-agent/` on your machine. Override the location by setting the `DATA_DIR` environment variable before launching.

---

## 2. Configuring a Model

The app works with any **OpenAI-compatible** API endpoint (OpenAI, Anthropic via compatibility layer, Azure OpenAI, local models via Ollama or LM Studio, etc.).

### Adding a config

1. Open **Settings** (gear icon in the header or sidebar).
2. Navigate to **Models**.
3. Click **Add Config**.
4. Fill in the fields:

| Field | Description | Example |
|-------|-------------|---------|
| Name | A label you choose | `GPT-4o` |
| API Key | Your provider's secret key | `sk-...` |
| Base URL | API endpoint | `https://api.openai.com/v1` |
| Model | Model identifier | `gpt-4o` |
| Max Tokens | Maximum response length | `4096` |
| Temperature | Randomness (0 = deterministic, 1 = creative) | `0.7` |
| Default | Use this config for new sessions | toggle |

5. Click **Test Connection** to verify the key and endpoint before saving.
6. Click **Save**.

API keys are encrypted with AES-256-GCM before being written to disk.

### Switching models mid-session

Click the model selector in the session header to swap the active config for the current session without affecting other sessions.

---

## 3. Having a Conversation

### Sending a message

Type your message in the input area at the bottom and press **Enter** (or **Cmd/Ctrl+Enter** depending on your settings). To insert a newline without sending, press **Shift+Enter**.

### Attaching files

Drag an image or text file onto the input area, or click the attachment icon. Images are sent as base64 inline content to vision-capable models. Text files are appended to your message as plain text.

### Stopping a response

Click the **Stop** button while the model is generating, or press **Cmd/Ctrl+Shift+Escape** for an emergency abort that also stops all running workflows.

### Selecting text

Select any text in a message to reveal the **selection toolbar** with quick actions:
- **Explain** — ask the model to explain the selection
- **Translate** — translate to a target language
- **Summarize** — condense the selection

### Regenerating a response

Hover over any assistant message and click the **Regenerate** icon to re-run the model on the same input.

---

## 4. Organizing Sessions with Folders

### Creating a folder

Click the **+** icon next to "Folders" in the left sidebar. Give the folder a name. Folders can be nested.

### Moving sessions

Drag a session from the sidebar into a folder, or right-click a session and choose **Move to folder**.

### Folder defaults

Right-click a folder and choose **Settings** to configure:
- **Default Model** — all new sessions created inside this folder use this config.
- **Default System Prompt** — new sessions inherit this system prompt.

### Reordering

Drag folders or sessions to reorder them.

---

## 5. Knowledge Base (RAG)

The knowledge base lets the model answer questions about your own documents. Embedding and retrieval run **entirely offline** using a local ONNX model.

### Indexing a document

1. Open **Settings → Knowledge Base**.
2. Click **Upload** and select a file, or drag files directly from your OS file manager.

Supported formats: PDF, DOCX, TXT, Markdown, CSV, XLSX (max 50 MB each).

Indexing runs in the background. The status indicator shows `pending → indexing → indexed`. The first upload downloads the embedding model (~60 MB) to `~/.ai-agent/models/`.

### Enabling RAG for a session

Toggle the **RAG** switch in the session header. When enabled, the app retrieves up to 5 relevant passages from your indexed documents and injects them into the system prompt before each reply.

Citations appear below the assistant response, showing which document and chunk each piece of information came from.

### Re-indexing

If a document changes on disk, open **Settings → Knowledge Base**, find the document, and click **Re-index**.

---

## 6. Tools & File Operations

When **Tools** mode is active (toggle in the session header), the model can call built-in tools to interact with your computer.

### Built-in tools

| Tool | Sensitivity | What it does |
|------|------------|--------------|
| `read_file` | read | Reads a file's contents |
| `write_file` | write | Creates or overwrites a file |
| `list_dir` | read | Lists directory contents |
| `move_file` | write | Moves or renames a file |
| `copy_file` | write | Copies a file |
| `delete_file` | write | Deletes a file |
| `create_dir` | write | Creates a directory |
| `search_web` | read | Searches the web via Tavily or SerpAPI |
| `open_url` | read | Opens a URL in the browser agent |
| `extract_text` | read | Extracts text from a web page |

### Confirmation flow

- **`read` tools** execute automatically.
- **`write` and `execute` tools** pause and show a confirmation dialog. You can:
  - **Confirm** — runs the tool.
  - **Deny** — skips the tool call; the model receives an error result.

### Artifacts sidebar

When `write_file` creates a file the **Artifacts** sidebar opens automatically, showing a preview of the generated file.

### Working directory

Set a working directory in **Settings → Sandbox**. The model is told to base all relative file paths on this directory.

---

## 7. Skills — Slash Commands

Skills are reusable prompt templates that activate with a trigger command.

### Using a built-in skill

In the message input, type `/` to open the command menu. Built-in skills include:

| Trigger | What it does |
|---------|-------------|
| `/整理文件` | File Organizer — sorts files by type |
| `/搜索总结` | Search & Summarize — web search + summary |
| `/旅行规划` | Travel Planner — builds a trip itinerary |

Select a skill from the menu or keep typing to filter. Press **Enter** to activate it.

### Creating a skill

1. Open **Settings → Skills** (or the Skills panel in the sidebar).
2. Click **New Skill**.
3. Fill in:
   - **Name** — display name
   - **Trigger Command** — the `/command` text (optional)
   - **Persona Prompt** — a system prompt injected when this skill is active
   - **Tools** — which tools the skill is allowed to use
4. Click **Save**.

### Saving a skill from a conversation

After a good session, click **Save as Skill** in the session menu to capture the session's system prompt and tools as a reusable skill.

### Memory slash commands

In any message, you can manage memories directly:
- `/remember <text>` — saves `<text>` as a long-term fact.
- `/forget <topic>` — finds the most relevant memory about `<topic>` and deletes it.

---

## 8. Long-Term Memory

The app automatically extracts facts, preferences, habits, and task patterns from your conversations and stores them as **memories**. These are injected into future conversations when relevant.

### Viewing memories

Click the **Memory** icon in the sidebar to open the Memory panel. Memories are grouped by category:
- **Preference** — stated preferences ("I prefer dark mode")
- **Fact** — factual statements ("My name is Alice")
- **Habit** — recurring behaviors
- **Task Pattern** — recurring task workflows

### Managing memories

- Click the trash icon next to a memory to delete it.
- Use the **Purge** button to bulk-delete by category or age.

### Disabling memory

Go to **Settings → General** and toggle **Memory** off to stop automatic extraction and injection.

---

## 9. Workflows

Workflows are multi-step automation graphs that coordinate specialized agents.

### Viewing workflows

Open the **Workflow** panel from the sidebar icons.

### Creating a workflow

**Option A — Natural language planning:**
1. Click **Plan with AI** and describe your goal.
2. The planner generates a workflow graph step-by-step.
3. Review the graph and click **Save** to keep it.

**Option B — Manual:**
1. Click **New Workflow**.
2. Use the visual node editor to add nodes and connect them with edges.

### Node types

| Type | Purpose |
|------|---------|
| `start` | Entry point |
| `action` | Runs an agent or tool |
| `decision` | Branches based on a condition |
| `end` | Terminal node |

### Running a workflow

Select a workflow and click **Run**. You can:
- **Pause** — suspends after the current node completes.
- **Resume** — continues from the checkpoint.
- **Cancel** — stops immediately; status becomes `cancelled`.
- **Skip node** — skips a specific node.
- **Retry node** — retries a failed node.

### Workflow logs

Click a workflow to expand per-node logs showing input, output, duration, and error details.

---

## 10. Triggers (Scheduled Automation)

Triggers automatically fire workflows on a schedule or in response to file system events.

### Cron trigger

1. Open **Settings → Triggers** or the Triggers panel.
2. Click **New Trigger**.
3. Choose type **Cron**.
4. Enter a cron expression (e.g. `0 9 * * 1-5` for weekdays at 9am) or click **Parse from text** and type a description like "every weekday at 9am".
5. Choose a workflow template to run.
6. Click **Save**.

### File event trigger

Choose type **File Event** and enter:
- **Watch Path** — directory or file to watch.
- **Event** — `add`, `change`, or `unlink`.

### Testing a trigger

Click **Test** to fire the trigger immediately without waiting for its schedule.

---

## 11. MCP Servers

MCP (Model Context Protocol) servers extend the model with additional tools provided by external processes.

### Adding an MCP server

1. Open **Settings → MCP Servers**.
2. Click **Add Server**.
3. Choose type:
   - **stdio** — starts a local process. Provide the command and arguments (e.g. `npx -y @modelcontextprotocol/server-filesystem`).
   - **HTTP** — connects to an existing SSE endpoint. Provide the URL.
4. Toggle **Enabled** to start the server.

The app discovers tools exposed by the server and makes them available in tool-enabled sessions.

### Importing from a .mcp file

Click **Import** and select a `.mcp` JSON file. The app scans it for potentially dangerous operations and shows a warning if any are found.

---

## 12. Floating Window

The floating window is a lightweight chat widget you can summon from anywhere on your desktop.

### Opening the float window

Use the configured global shortcut (default: **Cmd/Ctrl+Shift+Space**, configurable in **Settings → General → Hotkeys**). A small chat window appears over your current app.

### Expanding to main window

Click **Expand** in the float window header. The conversation opens as a full session in the main window.

---

## 13. Settings Reference

| Section | Key Settings |
|---------|-------------|
| **Models** | Add/edit/delete model configurations, test connections |
| **General** | Theme, hotkeys, minimize-to-tray, memory on/off |
| **Knowledge Base** | Upload documents, view index status, re-index, delete |
| **Memory** | View stats, purge, configure extraction frequency |
| **Sandbox** | Allowed file paths and domains for tool execution |
| **Workflows** | View and manage saved workflows and templates |
| **Triggers** | Create and manage cron and file-event triggers |
| **MCP Servers** | Add, configure, start/stop MCP server processes |
| **Skills** | Create, edit, import, export skills |
| **Subscription** | View license tier and usage |
| **Data** | Export all data, import from backup |
| **About** | Version info |

---

## 14. Data Export & Import

### Exporting

Go to **Settings → Data** and click **Export**. A JSON file is saved containing all sessions and messages.

### Importing

Go to **Settings → Data**, click **Import**, and select a previously exported JSON file. Existing data is not deleted; imported sessions are merged.

---

## 15. Troubleshooting

| Problem | Likely Cause | Solution |
|---------|-------------|----------|
| "API Key 无效" / `401` error | Wrong API key or endpoint | Re-check API key and Base URL in model config. Click **Test Connection**. |
| "请求频率超限" / `429` error | Rate limit hit | Wait a moment and retry, or switch to a different model config. |
| Streaming stops mid-response | Network issue or model timeout | Check that the backend sidecar is running (`make dev-server`). Restart the app. |
| Knowledge indexing stuck on "indexing" | Embedding model download interrupted | Check network connection; the ONNX model (~60 MB) downloads on first use to `~/.ai-agent/models/`. |
| Tool confirmation dialog appears for every file read | `auto_execute_enabled` is `false` | Go to **Settings → Sandbox** and enable auto-execute for read-level tools, or confirm once per action. |
| Float window hotkey not working | Hotkey conflict with another app | Go to **Settings → General → Hotkeys** and assign a different shortcut. The app shows a conflict notification. |
| App closes instead of going to tray | `minimize_to_tray` is off | Go to **Settings → General** and enable **Minimize to tray**. |
| Memories not being extracted | Memory feature disabled | Go to **Settings → General** and toggle **Memory** on. |
| "FTS5 not available, search will use LIKE fallback" in logs | SQLite built without FTS5 | Search still works via LIKE queries; install a SQLite build with FTS5 for better performance. |

### Resetting data

To start fresh, quit the app and delete `~/.ai-agent/` (or the directory you set with `DATA_DIR`). All sessions, configs, and embeddings will be removed.

### Logs

Backend logs appear in the terminal where you ran `make dev` or `make dev-server`. For packaged builds, logs are written to the system console.
