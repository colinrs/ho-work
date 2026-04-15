# Implementation Plan: Desktop Integration Assistant (V2.0)

## Overview

将 Desktop AI Agent 从聊天助手升级为系统级智能助理。按 DDD 分层模式（entity → repository → service → router）逐步构建后端 domain 模块，再实现前端 Zustand store 和 React 组件，最后改造 chat.service 接入 LangChain tool-calling 完成端到端集成。

实现语言：TypeScript（前端 React 19 + 后端 Node.js Express）

## Tasks

- [x] 1. 数据库迁移与前端类型扩展
  - [x] 1.1 在 `server/src/shared/db.ts` 中添加 V2.0 数据库迁移
    - 使用 idempotent migration guard 模式（与现有 folders/drafts 迁移一致）
    - 创建 `tools` 表：id, name, description, schema_json, is_builtin, sensitivity, created_at
    - 创建 `tool_executions` 表：id, session_id, tool_name, parameters_json, result_status, error_message, duration_ms, created_at，FK → sessions(id) ON DELETE CASCADE
    - 创建 `idx_tool_executions_session` 索引
    - 初始化 app_settings 默认键值：subscription_level="free", file_permissions="[]", domain_permissions="[]", app_permissions="[]", search_provider="tavily", search_api_key="", auto_execute_enabled="false", daily_executions_reset_date="", daily_execution_count="0"
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5_

  - [ ]* 1.2 编写属性测试：迁移幂等性
    - **Property 2: Idempotent migration and tool seeding**
    - 在 `server/src/__tests__/tool-registry.property.test.ts` 中验证多次调用 seedBuiltinTools() 后 tools 表行数和内容不变
    - **Validates: Requirements 1.2, 10.4**

  - [x] 1.3 扩展前端类型定义 `src/types.ts`
    - 新增 ToolSensitivity, ExecutionStatus, Tool, ToolExecution, PendingConfirmation, SandboxPermissions, SubscriptionInfo 类型
    - 保持与后端字段命名一致（camelCase）
    - _Requirements: 10.1, 10.2_

- [x] 2. Tool Domain — 工具注册表
  - [x] 2.1 创建 `server/src/domain/tool/` 模块
    - `tool.entity.ts`：定义 Tool 接口和 ToolSensitivity 类型
    - `tool.repository.ts`：实现 findAll, findByName, upsert, seedBuiltins（使用 INSERT OR IGNORE 幂等写入）
    - `tool.service.ts`：实现 getAll, getByName, seedBuiltinTools（种子 17 个 builtin tools），toLangChainTools
    - `tool.router.ts`：GET /api/tools, GET /api/tools/available
    - 在 `server/src/index.ts` 注册路由，启动时调用 seedBuiltinTools()
    - _Requirements: 1.1, 1.2, 1.3, 3.1, 4.2, 5.1, 6.1_

  - [ ]* 2.2 编写属性测试：工具名称解析
    - **Property 3: Tool name resolution**
    - 在 `server/src/__tests__/tool-registry.property.test.ts` 中验证存在的工具名返回成功，不存在的返回结构化错误
    - **Validates: Requirements 1.3**

  - [ ]* 2.3 编写属性测试：危险工具需确认
    - **Property 1: Dangerous tools require confirmation**
    - 在 `server/src/__tests__/tool-registry.property.test.ts` 中验证 write/execute 工具返回 needsConfirmation: true，read 工具直接执行
    - **Validates: Requirements 1.1, 1.4**

- [x] 3. Execution Domain — 执行引擎与日志
  - [x] 3.1 创建 `server/src/domain/execution/` 模块
    - `execution.entity.ts`：定义 ToolExecution 接口和 ExecutionStatus 类型
    - `execution.repository.ts`：实现 create, updateStatus, findBySessionId, deleteBySessionId
    - `execution.service.ts`：实现核心 executeTool 流程（权限检查 → 配额 → 确认 → 调用 → 日志），confirmExecution, abortAll（AbortController 管理），getSessionLog, exportLog（Markdown 格式）
    - `execution.router.ts`：GET /api/executions/:sessionId, POST /api/executions/:id/confirm, POST /api/executions/abort/:sessionId, GET /api/executions/:sessionId/export
    - 在 `server/src/index.ts` 注册路由
    - _Requirements: 1.4, 1.5, 1.6, 1.8, 9.1, 9.2, 9.3, 9.6, 9.7_

  - [ ]* 3.2 编写属性测试：执行日志完整性
    - **Property 4: Execution logging completeness**
    - 在 `server/src/__tests__/execution.property.test.ts` 中验证每次调用（成功/失败/中止）都产生一条完整记录
    - **Validates: Requirements 1.5, 1.6**

  - [ ]* 3.3 编写属性测试：执行记录字段完整性
    - **Property 18: Execution entry completeness**
    - 在 `server/src/__tests__/execution.property.test.ts` 中验证 toolName/createdAt 非空，failed 状态有 errorMessage，success/failed 有 durationMs
    - **Validates: Requirements 9.2, 9.3**

  - [ ]* 3.4 编写属性测试：级联删除执行记录
    - **Property 19: Cascade delete of execution records**
    - 在 `server/src/__tests__/execution.property.test.ts` 中验证删除 session 后关联的 tool_executions 记录为 0
    - **Validates: Requirements 9.6, 10.5**

  - [ ]* 3.5 编写属性测试：日志导出包含所有条目
    - **Property 20: Log export contains all entries**
    - 在 `server/src/__tests__/execution.property.test.ts` 中验证导出 Markdown 包含 N 条记录的工具名和状态
    - **Validates: Requirements 9.7**

- [x] 4. Sandbox Domain — 沙盒权限管理
  - [x] 4.1 创建 `server/src/domain/sandbox/` 模块
    - `sandbox.service.ts`：实现文件路径检查（checkFilePath，基于 path.resolve 判断是否为授权路径的子路径）、域名检查（checkDomain，提取 hostname 匹配授权域名及子域名）、App 权限检查、OS 级路径可访问性预检（fs.accessSync）
    - `sandbox.router.ts`：GET /api/sandbox/permissions, PUT /api/sandbox/file-permissions, PUT /api/sandbox/domain-permissions, PUT /api/sandbox/app-permissions, POST /api/sandbox/check-path
    - 在 `server/src/index.ts` 注册路由
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.7, 2.8_

  - [ ]* 4.2 编写属性测试：Settings 持久化往返一致性
    - **Property 5: Settings persistence round-trip**
    - 在 `server/src/__tests__/sandbox.property.test.ts` 中验证 JSON 数组写入后读取解析与原始值相等
    - **Validates: Requirements 2.1, 2.2, 2.3, 5.8**

  - [ ]* 4.3 编写属性测试：文件路径沙盒执行
    - **Property 6: File path sandbox enforcement**
    - 在 `server/src/__tests__/sandbox.property.test.ts` 中验证路径在授权文件夹内返回 allowed，否则返回错误消息
    - **Validates: Requirements 2.4**

  - [ ]* 4.4 编写属性测试：域名沙盒执行
    - **Property 7: Domain sandbox enforcement**
    - 在 `server/src/__tests__/sandbox.property.test.ts` 中验证匹配域名/子域名返回 allowed，否则返回 needsConfirmation
    - **Validates: Requirements 2.5**

- [x] 5. Checkpoint — 核心框架验证
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Subscription Domain — 订阅模块（V2.0 stub）
  - [x] 6.1 创建 `server/src/domain/subscription/` 模块（stub 实现）
    - `subscription.service.ts`：getLevel() 始终返回 "pro"，checkQuota() 始终返回 { allowed: true }，incrementDailyCount() 为 no-op，getDailyCount() 返回 0，isTrialActive() 返回 true，validateLicenseKey/activateLicense 保留接口但返回固定值
    - `subscription.router.ts`：GET /api/subscription, POST /api/subscription/activate
    - 在 `server/src/index.ts` 注册路由
    - _Requirements: 8.1, 8.2, 8.3, 8.4 (V2.0 deferred — stub only)_

  - [ ]* 6.2 编写属性测试：V2.0 始终 Pro 行为
    - **Property 12: Subscription-based access control (V2.0 deferred)**
    - 在 `server/src/__tests__/subscription.property.test.ts` 中验证 getLevel() 始终返回 "pro"，checkQuota() 始终返回 allowed
    - **Validates: Requirements 8.2, 8.3, 8.4, 8.5, 8.6 (deferred)**

  - [ ]* 6.3 编写属性测试：License 和试用生命周期（V2.0 stub）
    - **Property 17: License and trial lifecycle (V2.0 deferred)**
    - 在 `server/src/__tests__/subscription.property.test.ts` 中验证 V2.0 下 getLevel() 始终返回 "pro"，不受 trial/license 状态影响
    - **Validates: Requirements 8.7, 8.8, 8.9 (deferred)**

- [x] 7. File System Domain — 文件系统工具集
  - [x] 7.1 创建 `server/src/domain/file-system/` 模块
    - `file-system.service.ts`：注册 8 个 LangChain StructuredTool（read_file, write_file, list_dir, move_file, rename_file, create_folder, delete_file, batch_rename）
    - 每个 Tool 的 _call() 内部：sandboxService.checkFilePath → 文件大小 < 50MB 检查 → 批量 < 100 文件检查 → 执行操作 → 捕获 EACCES/EBUSY 错误返回对应中文消息
    - 支持 UTF-8 编码文件路径
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8_

  - [ ]* 7.2 编写属性测试：文件操作限制
    - **Property 8: File system operation limits**
    - 在 `server/src/__tests__/file-system.property.test.ts` 中验证 >50MB 文件被拒绝，>100 文件批量被拒绝，合法操作正常执行
    - **Validates: Requirements 3.6, 3.7**

- [x] 8. Browser Domain — 浏览器自动化
  - [x] 8.1 创建 `server/src/domain/browser/` 模块
    - `browser.service.ts`：注册 6 个 LangChain StructuredTool（open_url, navigate_to, click_selector, type_text, extract_text, submit_form）
    - 实现 Playwright headless Chromium 实例管理：Map<sessionId, { browser, context, page }> 实例池
    - 实现 1s 操作间隔 throttle、stealth 插件（playwright-extra + puppeteer-extra-plugin-stealth）、随机 user-agent
    - 实现隔离 browser profile（无持久 cookies）、元素未找到重试 2 次（间隔 2s）
    - 实现 500MB 内存监控（process.memoryUsage），超限自动关闭
    - 实现 launchBrowser, closeBrowser, isActive, getMemoryUsage
    - Session 结束时 closeBrowser 释放资源
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 4.12_

  - [ ]* 8.2 编写属性测试：浏览器操作速率限制
    - **Property 9: Browser action rate limiting**
    - 在 `server/src/__tests__/browser.property.test.ts` 中验证连续操作间隔 >= 1000ms
    - **Validates: Requirements 4.5**

  - [ ]* 8.3 编写属性测试：单 Session 单浏览器实例
    - **Property 10: Single browser instance per session lifecycle**
    - 在 `server/src/__tests__/browser.property.test.ts` 中验证同一 sessionId 只有一个活跃实例，close 后 isActive 返回 false
    - **Validates: Requirements 4.7, 4.11**

- [x] 9. Web Search Domain — 网页搜索工具
  - [x] 9.1 创建 `server/src/domain/web-search/` 模块
    - `web-search.service.ts`：注册 search_web LangChain StructuredTool
    - 根据 setting `search_provider` 选择 Tavily/Serper/DuckDuckGo
    - 返回结构化 JSON：{ title, snippet, url }[]，最多 10 条
    - 支持搜索操作符（site: 等）透传
    - search_api_key 使用现有 crypto.ts 加解密
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.8, 5.9_

  - [ ]* 9.2 编写属性测试：搜索结果结构和数量
    - **Property 11: Search result structure and count invariant**
    - 在 `server/src/__tests__/web-search.property.test.ts` 中验证结果数组长度 <= 10，每个元素有非空 title/snippet/url
    - **Validates: Requirements 5.2, 5.3**

  - [ ]* 9.3 编写属性测试：API Key 加密往返
    - **Property 13: API key encryption round-trip**
    - 在 `server/src/__tests__/crypto.property.test.ts` 中验证 decrypt(encrypt(K)) === K 且加密后不等于原文
    - **Validates: Requirements 5.9**

- [x] 10. Checkpoint — 工具模块验证
  - Ensure all tests pass, ask the user if questions arise.

- [x] 11. Copilot Domain — App Copilot 集成
  - [x] 11.1 创建 `server/src/domain/copilot/` 模块
    - `copilot.service.ts`：注册 2 个 LangChain StructuredTool（read_editor_context, insert_suggestion）
    - 实现 file watcher 机制（chokidar）监控授权 App workspace 目录
    - read_editor_context：读取当前活跃文件内容（仅文本文件，排除二进制/图片）
    - insert_suggestion：将建议写回源文件指定位置
    - 实现 startWatcher, stopWatcher, getStatus
    - sandboxService.checkApp 权限检查
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.7_

  - [ ]* 11.2 编写属性测试：Copilot 纯文本过滤
    - **Property 14: Copilot text-only filtering**
    - 在 `server/src/__tests__/copilot.property.test.ts` 中验证二进制/图片扩展名被排除，文本扩展名被接受
    - **Validates: Requirements 6.7**

- [x] 12. Drag-Drop RAG 扩展
  - [x] 12.1 扩展现有 Knowledge 模块支持拖拽 RAG
    - 在 `server/src/domain/knowledge/` 中扩展解析能力：新增 csv-parse 和 xlsx 依赖
    - 实现文件类型验证（PDF, DOCX, TXT, MD, CSV, XLSX）
    - 实现多文件并发限制队列（max 2 concurrent）
    - 实现文件数量限制（单次 <= 5）
    - 复用现有 mammoth (DOCX) 和 pdf-parse (PDF) 解析库
    - _Requirements: 7.1, 7.3, 7.4, 7.5, 7.6, 7.9_

  - [ ]* 12.2 编写属性测试：拖拽文件验证
    - **Property 15: Drag-drop file validation**
    - 在 `server/src/__tests__/drag-rag.property.test.ts` 中验证 >5 文件被拒绝，支持的扩展名被接受，不支持的被拒绝
    - **Validates: Requirements 7.1, 7.3, 7.4, 7.5**

  - [ ]* 12.3 编写属性测试：索引并发限制
    - **Property 16: Indexing concurrency limit**
    - 在 `server/src/__tests__/drag-rag.property.test.ts` 中验证任意时刻最多 2 个文件处于 indexing 状态
    - **Validates: Requirements 7.6**

- [x] 13. Chat Service 改造 — Tool-Calling 集成
  - [x] 13.1 改造 `server/src/domain/chat/chat.service.ts` 支持 tool-calling
    - 引入 `createReactAgent` 或手动 tool-calling loop
    - LLM 返回 tool_calls 时触发 executionService.executeTool()
    - 支持 SSE 事件扩展：chunk, tool_call, confirmation_required, tool_result, done, error
    - 如需确认（sensitivity write/execute）→ 发送 confirmation_required 事件，暂停等待
    - 工具结果注入回 LLM 继续生成
    - 集成 AbortController 支持紧急中止
    - _Requirements: 1.7, 1.4, 1.8_

  - [x] 13.2 改造 `server/src/domain/chat/chat.router.ts` 支持新 SSE 事件
    - 扩展 SSE send 函数支持 tool_call / confirmation_required / tool_result 事件类型
    - 在 res.on('close') 中调用 executionService.abortAll 释放资源
    - _Requirements: 1.7, 1.8_

- [x] 14. Checkpoint — 后端集成验证
  - Ensure all tests pass, ask the user if questions arise.

- [x] 15. 前端 Stores — 状态管理层
  - [x] 15.1 创建 `src/stores/toolStore.ts`
    - 实现 tools, availableTools 状态
    - 实现 loadTools action（GET /api/tools）
    - _Requirements: 1.1_

  - [x] 15.2 创建 `src/stores/executionStore.ts`
    - 实现 executions（Record<sessionId, ToolExecution[]>）、pendingConfirmation、consoleExpanded 状态
    - 实现 loadExecutions, confirmExecution, rejectExecution, abortAll, toggleConsole, exportLog actions
    - _Requirements: 1.4, 1.8, 9.1, 9.4, 9.7_

  - [x] 15.3 创建 `src/stores/sandboxStore.ts`
    - 实现 filePermissions, domainPermissions, appPermissions 状态
    - 实现 loadPermissions, addFolder（调用 Tauri directory picker）, removeFolder, addDomain, removeDomain actions
    - _Requirements: 2.1, 2.2, 2.3, 2.6, 2.7_

  - [x] 15.4 创建 `src/stores/subscriptionStore.ts`（minimal stub）
    - 实现 level（始终 "pro"）, trialEnd, dailyCount, dailyLimit 状态
    - 实现 loadSubscription action（GET /api/subscription）
    - _Requirements: 8.1 (V2.0 stub)_

  - [x] 15.5 改造 `src/stores/sessionStore.ts` 支持 tool-calling SSE 事件
    - 扩展 sendMessage 中 ReadableStream 解析，处理 tool_call / confirmation_required / tool_result 事件
    - tool_call 事件触发 executionStore 更新
    - confirmation_required 事件设置 pendingConfirmation 状态
    - 集成紧急中止热键（CmdOrCtrl+Shift+Esc）调用 abortAll
    - _Requirements: 1.7, 1.8, 9.1_

- [x] 16. 前端组件 — Execution Console
  - [x] 16.1 创建 `src/components/Execution/ExecutionConsole.tsx`
    - 可折叠面板，显示当前 Session 的工具调用时间线
    - 每条记录显示工具名、参数摘要、状态指示器（pending/running/success/failed）
    - 完成后更新 duration 显示
    - 支持 "导出日志" 按钮（Markdown 格式）
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.7_

  - [x] 16.2 创建 `src/components/Execution/ExecutionEntry.tsx`
    - 单条执行记录组件，支持展开/折叠详情
    - 展开后显示完整参数和结果 payload
    - _Requirements: 9.5_

  - [x] 16.3 创建 `src/components/Execution/ConfirmationDialog.tsx`
    - 敏感操作确认弹窗，显示操作预览（Markdown diff 列表）
    - 确认/拒绝按钮，调用 executionStore.confirmExecution / rejectExecution
    - _Requirements: 1.4, 3.3_

- [x] 17. 前端组件 — Sandbox 设置与 Subscription
  - [x] 17.1 创建 `src/components/Sandbox/SandboxSettings.tsx`
    - 权限管理设置页：文件夹（Tauri directory picker）、域名、App 集成的增删查
    - 文件夹使用 Tauri dialog API 选择
    - 显示 Copilot 连接状态（active/inactive）
    - 提供 VS Code / Obsidian 插件一键安装链接（Tauri shell.open）
    - _Requirements: 2.6, 6.6, 6.8_

  - [x] 17.2 创建 `src/components/Subscription/SubscriptionBanner.tsx`（minimal stub）
    - V2.0 下显示 "Pro（免费开放）" 状态
    - 保留升级提示 UI 结构，但不激活限制逻辑
    - _Requirements: 8.1 (V2.0 stub)_

- [x] 18. 前端组件 — Drag-Drop Zone 与 Chat 集成
  - [x] 18.1 创建 `src/components/Chat/DragDropZone.tsx`
    - 使用 Tauri drag-drop event + HTML5 DnD 实现拖拽区域
    - 文件类型验证（PDF, DOCX, TXT, MD, CSV, XLSX），不支持的类型显示错误 toast
    - 多文件拖拽支持（<= 5 个），超过显示 "每次最多拖入 5 个文件"
    - 索引进度 toast："正在索引 (2/5) 文件..." + 取消按钮
    - 索引完成后内容注入 RAG 上下文，可与工具联合操作
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8_

  - [x] 18.2 集成 DragDropZone 到现有 `src/components/Chat/ChatWindow.tsx`
    - 在 ChatWindow 中包裹 DragDropZone 组件
    - 拖拽时显示视觉反馈（高亮边框）
    - _Requirements: 7.1, 7.2_

- [x] 19. 全局热键与紧急中止
  - [x] 19.1 实现全局紧急停止热键
    - 在 Tauri 层注册 CmdOrCtrl+Shift+Esc 全局快捷键
    - 触发时调用 executionStore.abortAll，显示 toast "所有操作已中止"
    - 同时在 sidecar 端通过 POST /api/executions/abort/:sessionId 中止所有运行中操作
    - _Requirements: 1.8_

- [x] 20. 端到端集成与布线
  - [x] 20.1 集成所有后端 domain 模块到 execution.service
    - executionService.executeTool 内部根据 toolName 路由到对应 domain（file-system / browser / web-search / copilot）
    - 完整流程：toolService.getByName → subscriptionService.checkQuota → sandboxService.checkPermission → 确认（如需）→ tool.invoke → executionRepository.log
    - _Requirements: 1.3, 1.4, 1.5, 1.6, 1.7_

  - [x] 20.2 集成前端 ExecutionConsole 到 ChatWindow 布局
    - 在 ChatWindow 旁添加可折叠 ExecutionConsole 面板
    - ConfirmationDialog 作为全局 Modal 挂载
    - _Requirements: 9.1, 9.4_

  - [x] 20.3 集成 SandboxSettings 到现有设置页
    - 在 ConfigModal 或独立设置页中添加 Sandbox 权限管理 tab
    - 添加搜索引擎配置（provider 选择 + API key 输入）
    - _Requirements: 2.6, 5.8, 5.9_

  - [x] 20.4 安装新增 npm 依赖
    - 后端（server/）：playwright, playwright-extra, puppeteer-extra-plugin-stealth, @langchain/langgraph, csv-parse, xlsx
    - 前端：无新增依赖（Tauri API 已有）
    - _Requirements: 4.1, 4.6, 7.9_

- [x] 21. Final Checkpoint — 全部测试通过
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- 标记 `*` 的子任务为可选，可跳过以加速 MVP 交付
- 每个任务引用具体 Requirements 编号以确保可追溯性
- Checkpoints 确保增量验证，避免问题累积
- Property tests 使用 fast-check 库，配置 `{ numRuns: 100 }`，测试运行器为 node:test
- V2.0 订阅模块为 stub 实现：getLevel() 始终返回 "pro"，所有功能免费开放
- 后端遵循现有 DDD 模式：entity.ts → repository.ts → service.ts → router.ts
- 前端遵循现有模式：types.ts → store → component
