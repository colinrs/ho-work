# Implementation Plan: 自主工作流 Agent（autonomous-workflow-agent）

## 概述

基于设计文档，按 DDD 分层模式（entity → repository → service → router）逐领域实现，从数据层开始，逐步构建核心引擎，最后接入前端。每个领域模块实现后紧跟属性测试，确保增量正确性。

## Tasks

- [ ] 1. 类型定义与数据库 Schema 扩展
  - [ ] 1.1 在 `src/types.ts` 中添加 V3 类型定义
    - 添加 WorkflowStatus, WorkflowNodeType, WorkflowLogStatus, WorkflowNode, WorkflowEdge, WorkflowGraph, Workflow, WorkflowLog 类型
    - 添加 WorkflowTemplate, Agent, MemoryEntry, MemoryCategory 类型
    - 添加 TriggerType, TriggerStatus, FileEventConfig, InternalEventConfig, Trigger 类型
    - _Requirements: 1.3, 1.4, 1.5, 12.1-12.6_

  - [ ] 1.2 在 `server/src/shared/db.ts` 中添加 V3 数据库迁移
    - 创建 workflows, workflow_templates, workflow_logs, agents, memories, triggers 六张表
    - 使用现有 migration guard 模式（检查表是否存在再创建）
    - 初始化 6 个新 app_settings 键值（memory_enabled, max_memory_items, minimize_to_tray, notification_email, auto_execute_enabled, sensitive_ops_require_confirm）
    - 初始化 4 个内置 Agent（search-agent, file-agent, code-agent, api-agent）
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 5.2_

  - [ ]* 1.3 编写数据库迁移属性测试 `server/src/__tests__/migration.property.test.ts`
    - **Property 32: V3 数据库迁移完整性** — 验证迁移后 6 张新表存在且列定义正确，现有表数据不受影响
    - **Validates: Requirements 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7**
    - **Property 33: 外键 SET NULL 行为** — 验证删除 session 后 workflow.session_id 为 NULL 且记录保留；删除 folder 后 template.folder_id 为 NULL 且记录保留
    - **Validates: Requirements 12.9, 12.10**

- [ ] 2. Checkpoint — 确保类型定义和数据库迁移正确
  - 确保所有测试通过，ask the user if questions arise.

- [ ] 3. 工作流领域 — 实体、仓库、DAG 验证器
  - [ ] 3.1 创建 `server/src/domain/workflow/workflow.entity.ts`
    - 定义 Workflow, WorkflowNode, WorkflowEdge, WorkflowLog 后端实体类型
    - 实现 DB 行 ↔ 实体的转换函数（camelCase ↔ snake_case）
    - _Requirements: 1.3, 1.4, 1.5, 12.1, 12.3_

  - [ ] 3.2 创建 `server/src/domain/workflow/dag-validator.ts`
    - 实现 `validateDAG(graph)` 函数：检查恰好 1 个 start 节点、至少 1 个 end 节点、无环检测（DFS/Kahn）
    - 返回 `{ valid: boolean; errors: { nodeId: string; message: string }[] }`
    - 实现 `removeNodeWithEdges(graph, nodeId)` 函数：删除节点并级联清理关联边
    - _Requirements: 2.6, 2.7, 2.3_

  - [ ] 3.3 创建 `server/src/domain/workflow/workflow.repository.ts`
    - 实现 CRUD：create, findById, findAll, update, deleteById
    - 实现状态查询：findByStatus(status[])，用于崩溃恢复查询 running/paused 工作流
    - graph_json 字段使用 JSON.stringify/parse 序列化
    - _Requirements: 1.7, 14.1_

  - [ ] 3.4 创建 `server/src/domain/workflow/workflow-log.repository.ts`
    - 实现日志 CRUD：create, findByWorkflowId, findLastSuccessNode(workflowId)
    - 实现日志导出：exportAsMarkdown(workflowId)
    - _Requirements: 3.5, 14.3, 14.6_

  - [ ]* 3.5 编写工作流图属性测试 `server/src/__tests__/workflow.property.test.ts`（Part 1: P1-P4）
    - **Property 1: 工作流图结构合法性** — 验证节点类型、必填字段、边引用合法性、节点数量范围
    - **Validates: Requirements 1.3, 1.4, 1.5, 1.6**
    - **Property 2: 工作流持久化往返一致性** — 验证 graph_json 序列化/反序列化后图结构等价
    - **Validates: Requirements 1.7**
    - **Property 3: DAG 验证器正确性** — 验证合法 DAG 返回 valid，含环/缺 start/end 返回 invalid
    - **Validates: Requirements 2.6**
    - **Property 4: 节点删除级联清理边** — 验证删除节点后关联边被移除，其余不受影响
    - **Validates: Requirements 2.3**

- [ ] 4. 工作流领域 — TaskPlanner 与 WorkflowEngine
  - [ ] 4.1 创建 `server/src/domain/workflow/task-planner.ts`
    - 实现 `decomposeGoal(goal, config, memoryContext, signal, tokenBudget?)` 函数
    - 使用 LangGraph StateGraph 构造规划链，输出 `{ nodes, edges }` JSON
    - 实现 10s AbortSignal 超时控制
    - 实现 token 预算预估检查，超限时返回错误 "目标过于复杂，token 预算超限"
    - 目标模糊时返回 clarificationQuestions 列表
    - 校验生成的 DAG 合法性（调用 dag-validator），节点数 2-20
    - _Requirements: 1.1, 1.2, 1.6, 1.8, 1.9_

  - [ ] 4.2 创建 `server/src/domain/workflow/workflow-engine.ts`
    - 实现 WorkflowEngine 类：startExecution, resumeFromCheckpoint, pauseExecution, cancelExecution, skipNode, retryNode
    - 实现 Kahn 算法拓扑序执行，支持并发限制（maxConcurrentWorkflows=3）
    - 实现优先级队列：用户手动触发 priority=1（高），自动触发 priority=0（低）
    - 实现全局 token 计数器（tokenCounter Map），每个工作流独立计数，超 50k 时 interrupt + 汇总部分结果
    - 实现节点超时（60s）、指数退避重试（1s, 2s, 4s，最多 3 次）
    - 每个节点完成后持久化 checkpoint_json 和 last_checkpoint_at 到 workflows 表
    - 通过 EventCallback 发送实时执行事件（node_start, node_complete, node_failed 等）
    - 工作流排队机制：超并发限制时状态设为 queued
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.7, 3.8, 3.9, 3.10, 3.11, 5.8, 14.4, 14.5_

  - [ ] 4.3 创建 `server/src/domain/workflow/workflow.service.ts`
    - 集成 TaskPlanner + WorkflowEngine + Repository
    - 实现 planWorkflow, executeWorkflow, pauseWorkflow, cancelWorkflow, skipNode, retryNode
    - 实现崩溃恢复：findInterruptedWorkflows, resumeWorkflow, restartWorkflow, markAsFailed
    - _Requirements: 1.2, 3.1, 14.1, 14.2, 14.3_

  - [ ] 4.4 创建 `server/src/domain/workflow/workflow.router.ts`
    - 注册路由：POST /plan, GET /, GET /:id, PATCH /:id, POST /:id/execute, POST /:id/pause, POST /:id/cancel, POST /:id/skip-node, POST /:id/retry-node, DELETE /:id, GET /:id/logs, GET /:id/logs/export, GET /:id/events (SSE)
    - 在 `server/src/index.ts` 中注册 `/api/workflows` 路由
    - _Requirements: 3.5, 3.6, 14.6_

  - [ ]* 4.5 编写工作流引擎属性测试 `server/src/__tests__/workflow.property.test.ts`（Part 2: P5-P10）
    - **Property 5: 拓扑序执行顺序** — 验证对每条边 (u,v)，u 完成时间早于 v 开始时间
    - **Validates: Requirements 3.1**
    - **Property 6: 工作流并发限制** — 验证同时 running 的工作流不超过 3，超出为 queued
    - **Validates: Requirements 3.2**
    - **Property 7: 节点执行日志完整性** — 验证每个已完成节点在 workflow_logs 中有记录且 completed_at >= started_at
    - **Validates: Requirements 3.5**
    - **Property 8: 失败重试与暂停不变量** — 验证重试不超过 3 次，3 次后工作流状态为 paused
    - **Validates: Requirements 3.7, 3.8**
    - **Property 9: 跳过节点的下游传播** — 验证被跳过节点的依赖下游不执行，非依赖下游继续
    - **Validates: Requirements 3.9**
    - **Property 10: 工作流终态判定** — 验证所有节点 success/skipped 时工作流为 completed
    - **Validates: Requirements 3.10**

- [ ] 5. Checkpoint — 确保工作流核心引擎正确
  - 确保所有测试通过，ask the user if questions arise.

- [ ] 6. 工作流模板领域
  - [ ] 6.1 创建 `server/src/domain/workflow/workflow-template.repository.ts`
    - 实现 CRUD：create, findById, findAll, deleteById
    - 实现 findByFolderId 查询关联文件夹的默认模板
    - 实现 exportAsJson(id) 和 importFromJson(json) 方法
    - _Requirements: 4.1, 4.2, 4.3, 4.6, 4.7_

  - [ ] 6.2 在 `server/src/domain/workflow/workflow.service.ts` 中添加模板功能
    - 实现 saveAsTemplate(workflowId, name, description)
    - 实现 instantiateFromTemplate(templateId) — 从模板创建新工作流实例
    - 实现 associateTemplateWithFolder(templateId, folderId)
    - _Requirements: 4.1, 4.4, 4.5_

  - [ ] 6.3 在 `server/src/domain/workflow/workflow.router.ts` 中添加模板路由
    - 注册路由：GET /api/workflow-templates, POST /api/workflow-templates, POST /:id/instantiate, DELETE /:id, GET /:id/export, POST /import
    - 或创建独立的 `workflow-template.router.ts` 并在 index.ts 注册
    - _Requirements: 4.3, 4.4, 4.6, 4.7_

  - [ ]* 6.4 编写模板属性测试 `server/src/__tests__/workflow-template.property.test.ts`
    - **Property 11: 模板持久化往返一致性** — 验证保存模板后读取的 graph_json 与原始图等价
    - **Validates: Requirements 4.2**
    - **Property 12: 模板实例化保真** — 验证从模板创建的工作流实例节点/边集合与模板一致
    - **Validates: Requirements 4.4**
    - **Property 13: 模板删除不影响已有工作流** — 验证删除模板后已创建的工作流实例完整保留
    - **Validates: Requirements 4.6**
    - **Property 14: 模板导出导入往返** — 验证导出 JSON 后再导入产生等价模板
    - **Validates: Requirements 4.7**

- [ ] 7. Agent 领域 — 实体、仓库、服务、Orchestrator
  - [ ] 7.1 创建 `server/src/domain/agent/agent.entity.ts`
    - 定义 Agent 后端实体类型，DB 行 ↔ 实体转换函数
    - tools 字段 JSON 序列化/反序列化
    - _Requirements: 6.3_

  - [ ] 7.2 创建 `server/src/domain/agent/agent.repository.ts`
    - 实现 CRUD：create, findById, findAll, update, deleteById
    - 实现 findBuiltin() 查询内置 Agent
    - 删除前检查 is_builtin 标志，内置 Agent 拒绝删除
    - _Requirements: 6.3, 6.6_

  - [ ] 7.3 创建 `server/src/domain/agent/agent.service.ts`
    - 实现自定义 Agent CRUD，删除时检查活跃工作流引用
    - 实现 getAvailableTools() 返回所有可用工具列表
    - _Requirements: 6.1, 6.2, 6.5, 6.6_

  - [ ] 7.4 创建 `server/src/domain/agent/orchestrator.ts`
    - 使用 `@langchain/langgraph/prebuilt` 的 `createReactAgent` 为每个 Agent 创建 ReAct Agent
    - 使用 `@langchain/langgraph-supervisor` 的 `createSupervisor` 构建 Supervisor 团队
    - 实现 `buildAgentTeam(config)` 从 agents 表动态构建团队
    - 实现 `executeNodeWithAgents(team, nodeTask, input, threadId)` 执行单个节点
    - 实现 token 预算控制（50k 上限）和协作轮次限制（10 轮）
    - 定义工具注册表 toolRegistry：web_search, read_file, write_file, code_execute, http_request
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8_

  - [ ] 7.5 创建 `server/src/domain/agent/agent.router.ts`
    - 注册路由：GET /api/agents, POST /api/agents, PATCH /api/agents/:id, DELETE /api/agents/:id
    - 在 `server/src/index.ts` 中注册路由
    - _Requirements: 6.1_

  - [ ]* 7.6 编写 Agent 属性测试 `server/src/__tests__/agent.property.test.ts`
    - **Property 15: Agent 选择匹配工具绑定** — 验证 Orchestrator 选择的 Agent 的 tools 包含节点的 toolBinding
    - **Validates: Requirements 5.3, 6.4**
    - **Property 16: 协作轮次上限** — 验证单节点协作消息轮次不超过 10 轮
    - **Validates: Requirements 5.7**
    - **Property 17: Token 预算不变量** — 验证工作流执行累计 token 不超过 50,000
    - **Validates: Requirements 5.8**
    - **Property 18: 自定义 Agent 创建往返** — 验证创建后读取的记录字段值一致
    - **Validates: Requirements 6.2, 6.3**
    - **Property 19: 内置 Agent 不可删除** — 验证 is_builtin=true 的 Agent 删除被拒绝
    - **Validates: Requirements 6.6**
    - **Property 20: Agent 删除引用检查** — 验证被活跃工作流引用的 Agent 删除时返回警告
    - **Validates: Requirements 6.5**

- [ ] 8. Checkpoint — 确保 Agent 领域和 Orchestrator 正确
  - 确保所有测试通过，ask the user if questions arise.

- [ ] 9. 记忆领域 — 实体、仓库、MemoryService
  - [ ] 9.1 创建 `server/src/domain/memory/memory.entity.ts`
    - 定义 MemoryEntry 后端实体类型，DB 行 ↔ 实体转换函数
    - _Requirements: 7.2, 12.5_

  - [ ] 9.2 创建 `server/src/domain/memory/memory.repository.ts`
    - 实现 CRUD：create, findById, findAll(分页 + category/time 过滤), deleteMany(ids), deleteAll
    - 实现 count() 查询当前条目数
    - 实现 findOldest(n) 用于 FIFO 淘汰
    - 实现 exportAll() 和 importFromJson(entries)
    - _Requirements: 7.2, 7.6, 8.2, 8.4, 8.7, 8.8, 8.9_

  - [ ] 9.3 创建 `server/src/domain/memory/memory.service.ts`
    - 实现 addMemory(content, category, sourceSessionId) — 自动嵌入向量存入 LanceDB
    - 实现 retrieve(query, topK=3) — 向量相似度检索，cosine similarity > 0.6
    - 实现 extractFromWorkflowLog(workflowId) — 从执行日志自动提取 task_summary 记忆，含 LLM 质量过滤（isWorthRemembering）
    - 实现 isWorthRemembering(content) — LLM 判断内容是否值得长期记忆，避免低质噪声
    - 实现 detectAndStorePreference(message, sessionId) — 检测偏好语句并存储
    - 实现 enforceCapacity(maxItems=10000) — FIFO 淘汰超限条目
    - 实现异步后台索引：首次大量数据嵌入时不阻塞，前端显示 loading 提示
    - 检查 memory_enabled 设置，为 false 时跳过自动提取和检索
    - _Requirements: 7.1, 7.3, 7.4, 7.5, 7.6, 7.7, 8.5, 8.6_

  - [ ] 9.4 创建 `server/src/domain/memory/memory.router.ts`
    - 注册路由：GET /api/memories, POST /api/memories/search, DELETE /api/memories, DELETE /api/memories/all, GET /api/memories/export, POST /api/memories/import
    - 在 `server/src/index.ts` 中注册路由
    - _Requirements: 8.1, 8.3, 8.4, 8.7, 8.9_

  - [ ]* 9.5 编写记忆属性测试 `server/src/__tests__/memory.property.test.ts`
    - **Property 21: 记忆检索相似度阈值** — 验证返回的记忆条目余弦相似度均 > 0.6，数量不超过 top-k
    - **Validates: Requirements 7.5**
    - **Property 22: 记忆容量 FIFO 淘汰** — 验证超限时最早条目被删除，总数不超过上限
    - **Validates: Requirements 7.6**
    - **Property 23: 记忆批量删除** — 验证批量删除后指定 ID 的条目不再存在
    - **Validates: Requirements 8.4**
    - **Property 24: 记忆开关控制** — 验证 memory_enabled=false 时自动提取和检索被跳过
    - **Validates: Requirements 8.5, 8.6**
    - **Property 25: 记忆过滤查询** — 验证返回的条目满足 category 和时间范围过滤条件
    - **Validates: Requirements 8.8**
    - **Property 26: 记忆导出导入往返** — 验证导出 JSON 后再导入产生等价条目集合
    - **Validates: Requirements 8.9**

- [ ] 10. Checkpoint — 确保记忆领域正确
  - 确保所有测试通过，ask the user if questions arise.

- [ ] 11. 触发器领域 — CronScheduler、EventTrigger、服务
  - [ ] 11.1 创建 `server/src/domain/trigger/trigger.entity.ts`
    - 定义 Trigger 后端实体类型（统一 cron + event），DB 行 ↔ 实体转换函数
    - event_config 字段 JSON 序列化/反序列化
    - _Requirements: 9.2, 10.4, 12.6_

  - [ ] 11.2 创建 `server/src/domain/trigger/trigger.repository.ts`
    - 实现 CRUD：create, findById, findAll, update, deleteById
    - 实现 findEnabled() 查询所有启用的触发器
    - 实现 countEnabled() 用于活跃触发器数量限制（上限 20）
    - _Requirements: 9.2, 9.4, 10.4_

  - [ ] 11.3 创建 `server/src/domain/trigger/cron-scheduler.ts`
    - 实现 CronScheduler 类：register, enable, disable, remove
    - 实现 parseNaturalLanguage(description, chatConfig) — 通过 LLM 解析自然语言为 cron 表达式，返回 `{ cronPattern, humanReadable }` 供用户确认（如 "每周一 09:00 (系统时区)"）
    - 实现 detectMissedRuns(trigger, lastStartupTime) — 计算离线期间错过的执行次数
    - 实现 getNextRunTime(cronPattern) — 计算下次执行时间
    - 活跃任务上限 20 个
    - _Requirements: 9.1, 9.3, 9.4, 9.5, 9.7_

  - [ ] 11.4 创建 `server/src/domain/trigger/event-trigger.ts`
    - 实现 EventTriggerManager 类：registerFileWatcher, registerInternalEvent, remove
    - 使用 chokidar 监控文件系统事件，2 秒去抖窗口
    - 实现 validatePath(watchPath) — 检查路径可访问性
    - 路径不可访问时标记触发器 status=error
    - _Requirements: 10.1, 10.2, 10.3, 10.5, 10.6_

  - [ ] 11.5 创建 `server/src/domain/trigger/trigger.service.ts`
    - 集成 CronScheduler + EventTriggerManager + Repository
    - 实现 createTrigger, updateTrigger, toggleTrigger, deleteTrigger, testTrigger
    - 启动时恢复所有 enabled 触发器，检测错过的 cron 执行
    - 检查 auto_execute_enabled 设置，为 false 时触发器启动的工作流需手动确认
    - _Requirements: 9.3, 9.6, 9.7, 10.5, 10.7, 10.8, 13.1_

  - [ ] 11.6 创建 `server/src/domain/trigger/trigger.router.ts`
    - 注册路由：GET /api/triggers, POST /api/triggers, PATCH /api/triggers/:id, PATCH /api/triggers/:id/toggle, POST /api/triggers/:id/test, DELETE /api/triggers/:id, POST /api/triggers/parse-cron
    - 在 `server/src/index.ts` 中注册路由
    - _Requirements: 10.7, 10.8_

  - [ ]* 11.7 编写触发器属性测试 `server/src/__tests__/trigger.property.test.ts`
    - **Property 27: 触发器持久化往返** — 验证 cron/event 触发器持久化后读取字段一致
    - **Validates: Requirements 9.2, 10.4**
    - **Property 28: 活跃触发器数量上限** — 验证 enabled 触发器总数不超过 20
    - **Validates: Requirements 9.4**
    - **Property 29: 错过执行检测** — 验证检测到的错过次数等于离线期间应触发次数
    - **Validates: Requirements 9.7**
    - **Property 30: 文件事件去抖** — 验证 2 秒窗口内连续事件仅触发一次工作流
    - **Validates: Requirements 10.3**
    - **Property 31: 不可访问路径标记错误** — 验证不存在路径的触发器状态为 error
    - **Validates: Requirements 10.6**

- [ ] 12. Checkpoint — 确保触发器领域正确
  - 确保所有测试通过，ask the user if questions arise.

- [ ] 13. 安全与崩溃恢复
  - [ ] 13.1 实现操作安全分类函数
    - 在 `server/src/domain/workflow/workflow-engine.ts` 中添加 `classifyOperation(toolName)` 函数
    - safe: read_file, web_search, summarize 等读操作
    - sensitive: write_file, send_email, http_post, http_put, http_delete, code_execute
    - 敏感操作执行前检查 `sensitive_ops_require_confirm` 设置，为 true 时暂停等待确认
    - _Requirements: 13.2, 13.3, 13.5_

  - [ ] 13.2 实现崩溃恢复逻辑
    - 在 `server/src/domain/workflow/workflow.service.ts` 中添加 `recoverOnStartup()` 方法
    - 查询 status=running/paused 的工作流，返回中断工作流列表（名称 + 最后完成节点）
    - 实现三种恢复选项：从断点继续（读取 workflow_logs 确定恢复点）、重新开始、标记为失败
    - _Requirements: 14.1, 14.2, 14.3_

  - [ ]* 13.3 编写安全属性测试 `server/src/__tests__/security.property.test.ts`
    - **Property 34: 操作安全分类确定性** — 验证 read/search/summarize 归为 safe，write/email/POST/PUT/DELETE/execute 归为 sensitive，相同输入相同输出
    - **Validates: Requirements 13.2**
    - **Property 35: 敏感操作确认机制** — 验证 sensitive_ops_require_confirm=true 时暂停，false 时直接执行
    - **Validates: Requirements 13.3, 13.5**

  - [ ]* 13.4 编写崩溃恢复属性测试 `server/src/__tests__/recovery.property.test.ts`
    - **Property 36: 崩溃恢复发现中断工作流** — 验证 status=running/paused 的工作流被恢复查询返回
    - **Validates: Requirements 14.1**
    - **Property 37: 检查点恢复从正确节点继续** — 验证从最后 success 节点之后的下一个待执行节点开始
    - **Validates: Requirements 14.3**
    - **Property 38: 节点完成后检查点持久化** — 验证 checkpoint_json 和 last_checkpoint_at 被更新
    - **Validates: Requirements 14.4, 14.5**
    - **Property 39: 执行日志 Markdown 导出完整性** — 验证导出包含每条日志的 node_id、status、started_at、completed_at
    - **Validates: Requirements 14.6**

- [ ] 14. Checkpoint — 确保安全与恢复机制正确
  - 确保所有测试通过，ask the user if questions arise.

- [ ] 15. 前端 — Zustand Stores
  - [ ] 15.1 创建 `src/stores/workflowStore.ts`
    - 实现工作流状态管理：workflows 列表、当前编辑的 workflow、执行状态
    - 实现 actions：planWorkflow, fetchWorkflows, fetchWorkflow, updateWorkflow, executeWorkflow, pauseWorkflow, cancelWorkflow, skipNode, retryNode, deleteWorkflow
    - 实现 SSE 连接管理：subscribeToEvents(workflowId) 监听实时执行事件
    - 实现模板 actions：fetchTemplates, saveAsTemplate, instantiateTemplate, deleteTemplate, exportTemplate, importTemplate
    - API 基地址 `http://127.0.0.1:3001/api/workflows`
    - _Requirements: 1.2, 2.8, 3.4, 3.6, 3.11, 4.1, 4.3, 4.4, 4.7_

  - [ ] 15.2 创建 `src/stores/agentStore.ts`
    - 实现 Agent 列表状态管理和 CRUD actions
    - API 基地址 `http://127.0.0.1:3001/api/agents`
    - _Requirements: 5.9, 6.1_

  - [ ] 15.3 创建 `src/stores/memoryStore.ts`
    - 实现记忆列表状态管理（分页、过滤、搜索）
    - 实现 actions：fetchMemories, searchMemories, deleteMemories, deleteAllMemories, exportMemories, importMemories
    - API 基地址 `http://127.0.0.1:3001/api/memories`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.7, 8.8, 8.9_

  - [ ] 15.4 创建 `src/stores/triggerStore.ts`
    - 实现触发器列表状态管理和 CRUD actions
    - 实现 actions：fetchTriggers, createTrigger, updateTrigger, toggleTrigger, testTrigger, deleteTrigger, parseCron
    - API 基地址 `http://127.0.0.1:3001/api/triggers`
    - _Requirements: 9.1, 10.7, 10.8_

- [ ] 16. 前端 — 工作流编辑器与执行控制台
  - [ ] 16.1 创建 `src/components/Workflow/WorkflowEditor.tsx`
    - 使用 @xyflow/react 渲染 DAG 图，支持节点拖拽、连线、删除
    - 实现节点颜色状态：蓝色=执行中、绿色=已完成、红色=失败/无效
    - 实现 DAG 验证：实时检查 start/end 节点和环，无效时禁用"确认执行"按钮
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.6, 2.7, 2.8, 3.4_

  - [ ] 16.2 创建 `src/components/Workflow/NodePalette.tsx`
    - 节点拖拽面板，包含 start、action、decision、end 四种节点类型
    - _Requirements: 2.2_

  - [ ] 16.3 创建 `src/components/Workflow/NodeConfigPanel.tsx`
    - 节点属性编辑侧边栏：编辑 label、tool binding、参数
    - 选中节点时打开
    - _Requirements: 2.5_

  - [ ] 16.4 创建 `src/components/Workflow/ExecutionConsole.tsx`
    - 实时执行日志面板，显示时间戳 + 节点执行状态
    - 从 workflowStore 的 SSE 事件流读取数据
    - _Requirements: 3.6_

  - [ ] 16.5 创建 `src/components/Workflow/TemplateLibrary.tsx`
    - 模板库页面：列表展示 name、description、node count、created_at
    - 支持从模板创建工作流、删除模板、导出/导入模板
    - _Requirements: 4.3, 4.4, 4.6, 4.7_

- [ ] 17. 前端 — Agent、记忆、触发器管理页面
  - [ ] 17.1 创建 `src/components/Agent/AgentManager.tsx`
    - Agent CRUD 页面：列表展示所有 Agent（内置标记不可删除）
    - 创建/编辑表单：name、description、persona prompt、tools 多选
    - 删除时显示引用警告确认
    - _Requirements: 6.1, 6.2, 6.5, 6.6_

  - [ ] 17.2 创建 `src/components/Memory/MemoryManager.tsx`
    - 记忆管理页面：分页列表（content 前 100 字符预览、category badge、source session、created_at）
    - 向量搜索输入框、category/时间范围过滤器
    - 批量删除、清除所有记忆（确认弹窗）、导出/导入按钮
    - memory_enabled 全局开关（读取/写入 settings）
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.7, 8.8, 8.9_

  - [ ] 17.3 创建 `src/components/Trigger/TriggerManager.tsx`
    - 触发器管理页面：列表展示 name、type、status、last_run_at、next_run_at
    - 创建/编辑表单：cron 类型（自然语言输入 + 解析确认）、event 类型（路径 + 事件类型选择）
    - enable/disable 切换、手动测试、删除按钮
    - _Requirements: 9.1, 10.7, 10.8_

- [ ] 18. 前端 — 安全确认与崩溃恢复 UI
  - [ ] 18.1 创建敏感操作确认弹窗组件
    - 在 `src/components/Workflow/` 中创建 `ConfirmDialog.tsx`
    - 显示操作详情（操作类型、目标、参数），提供"允许"/"拒绝"按钮
    - 使用 Promise 模式等待用户响应
    - _Requirements: 13.3_

  - [ ] 18.2 创建崩溃恢复对话框组件
    - 在 `src/components/Workflow/` 中创建 `RecoveryDialog.tsx`
    - 列出中断的工作流（名称 + 最后完成节点）
    - 每个工作流提供三个选项："从断点继续执行"、"重新开始执行"、"标记为失败"
    - _Requirements: 14.1, 14.2_

  - [ ] 18.3 在 `src/App.tsx` 中集成崩溃恢复检查
    - 应用启动时调用后端恢复 API，若有中断工作流则弹出 RecoveryDialog
    - _Requirements: 14.1_

- [ ] 19. 前端 — 侧边栏导航与路由集成
  - [ ] 19.1 在侧边栏中添加新页面入口
    - 在 `src/components/Sidebar/` 中添加工作流、Agent、记忆、触发器的导航链接
    - 添加团队活动日志折叠面板入口
    - _Requirements: 5.9, 8.1, 10.7_

  - [ ] 19.2 集成工作流编辑器到聊天流程
    - 在 ChatWindow 中检测 TaskPlanner 返回的工作流，自动打开 WorkflowEditor
    - 工作流完成后提示"保存为模板"选项
    - _Requirements: 1.2, 2.1, 4.1_

- [ ] 20. Checkpoint — 确保前端组件完整集成
  - 确保所有测试通过，ask the user if questions arise.

- [ ] 21. Tauri 层 — 系统托盘与后台执行
  - [ ] 21.1 在 `src-tauri/` 中实现系统托盘管理
    - 配置 Tauri v2 系统托盘：图标、右键菜单（"打开主窗口"、"正在执行的工作流 (N)"、"退出"）
    - 关闭主窗口时根据 `minimize_to_tray` 设置决定最小化到托盘或退出
    - 退出时检查运行中的工作流，显示确认对话框
    - 工作流执行中显示托盘图标 badge（活跃工作流数量）
    - _Requirements: 11.1, 11.2, 11.3, 11.6, 11.7_

  - [ ] 21.2 实现系统通知桥接
    - 使用 Tauri Notification API 发送系统通知
    - 工作流完成/失败时发送通知（含工作流名称和状态）
    - 定时任务开始/完成时发送通知
    - 事件触发器路径不可访问时发送通知
    - _Requirements: 3.10, 9.5, 9.6, 10.6, 11.4_

  - [ ] 21.3 实现可选邮件通知
    - 在 `server/src/domain/workflow/workflow.service.ts` 中添加邮件通知逻辑
    - 检查 `notification_email` 设置，非空时使用 nodemailer 发送邮件摘要
    - _Requirements: 11.5_

- [ ] 22. 依赖安装与路由注册
  - [ ] 22.1 安装后端新依赖
    - 在 `server/` 目录安装：`@langchain/langgraph`, `@langchain/langgraph-supervisor`, `zod`, `node-cron`, `nodemailer`
    - 安装类型声明：`@types/node-cron`, `@types/nodemailer`
    - chokidar 已在项目中，确认版本兼容
    - _Requirements: 设计文档新增依赖_

  - [ ] 22.2 安装前端新依赖
    - 安装：`@xyflow/react`, `elkjs`
    - _Requirements: 设计文档新增依赖_

  - [ ] 22.3 在 `server/src/index.ts` 中注册所有新路由
    - 注册 `/api/workflows` → workflow.router
    - 注册 `/api/workflow-templates` → workflow-template.router（或合并到 workflow.router）
    - 注册 `/api/agents` → agent.router
    - 注册 `/api/memories` → memory.router
    - 注册 `/api/triggers` → trigger.router
    - 启动时调用 triggerService 恢复 enabled 触发器
    - 启动时调用 workflowService.recoverOnStartup() 检测中断工作流
    - _Requirements: 9.3, 14.1_

- [ ] 23. Final Checkpoint — 全功能集成验证
  - 确保所有测试通过，ask the user if questions arise.

## Notes

- 标记 `*` 的子任务为可选测试任务，可跳过以加速 MVP 开发
- 每个任务引用了具体的 Requirements 编号，确保需求可追溯
- Checkpoint 任务用于增量验证，确保每个领域模块独立正确后再推进
- 属性测试验证设计文档中的 39 个正确性属性，覆盖所有核心不变量
- 单元测试与属性测试互补：属性测试验证通用正确性，单元测试覆盖具体边界条件
- 后端遵循现有 DDD 分层模式（entity → repository → service → router），新增 4 个领域模块
- 前端遵循现有 Zustand + 功能目录组件模式，新增 4 个 store 和 4 个组件目录
