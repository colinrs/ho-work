# Agent 重构说明

## 变更概述

将工具调用实现从手动循环改为使用 LangChain 的 `bindTools` API，同时保留用户确认机制。

## 核心改进

### 1. 使用 LangChain bindTools

**之前：** 手动解析 `tool_calls`，手动构造 `ToolMessage`

**现在：** 使用 `llm.bindTools(tools)` 自动处理工具 schema 转换和调用格式

```typescript
// 自动将 StructuredTool 转换为 LLM 可理解的 function calling schema
const boundLlm = tools.length > 0 ? llm.bindTools(tools) : llm
```

### 2. 保留确认机制

工具执行流程：

```
LLM 生成 tool_calls
    ↓
检测到工具调用
    ↓
executionService.executeTool() 检查敏感度
    ↓
如果是 write/execute 工具 → 返回 needsConfirmation
    ↓
发送 confirmation_required 事件，暂停 Agent
    ↓
用户确认后通过 POST /api/executions/:id/confirm 继续
```

### 3. 简化代码结构

- 移除了 `AgentExecutor` 和 `createReactAgent`（过于复杂，难以集成确认流程）
- 保留手动循环，但使用 `bindTools` 简化工具绑定
- 工具执行逻辑完全委托给 `executionService`

## 关键代码

### 工具绑定

```typescript
const boundLlm = tools.length > 0 ? llm.bindTools(tools) : llm
const stream = await boundLlm.stream(lcMessages, { signal })
```

### 确认检查

```typescript
const execResult = await executionService.executeTool(sessionId, toolName, toolArgs, signal)

if (execResult.needsConfirmation) {
  onConfirmationRequired({
    executionId: execResult.id,
    toolName,
    params: toolArgs,
    sandboxWarning: execResult.sandboxWarning,
  })
  return { citations } // 暂停 Agent
}
```

### 工具结果注入

```typescript
lcMessages.push(new ToolMessage({
  tool_call_id: toolCallId,
  content: resultStr, // 工具执行结果
}))
```

## 优势

1. **更简洁**：使用 LangChain 原生 API，减少手动解析代码
2. **更可靠**：`bindTools` 自动处理不同模型的 function calling 格式差异
3. **保留控制**：手动循环确保确认机制正常工作
4. **易于扩展**：未来可以轻松添加更多工具或修改确认逻辑

## 兼容性

- 支持所有 OpenAI 兼容的 function calling 接口
- 支持 DeepSeek、Doubao、Claude 等主流模型
- 保持与现有前端代码 100% 兼容

## 测试建议

1. 测试读取工具（应立即执行）：`read_file`, `list_dir`, `search_web`
2. 测试写入工具（应触发确认）：`write_file`, `delete_file`, `create_folder`
3. 测试浏览器工具（应触发确认）：`open_url`, `click_selector`
4. 测试多轮工具调用（最多 10 轮）
5. 测试 RAG + 工具调用组合

## 回滚方案

如果遇到问题，可以通过 git 回退到之前的手动实现版本。两个版本的 API 接口完全一致。
