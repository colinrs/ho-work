# Design Document: Text Selection Toolbar

## Overview

Text Selection Toolbar 是一个纯前端功能，在用户选中聊天消息文字后弹出浮动工具栏，允许用户一键将选中内容连同预设提示词发送给当前会话的 AI。

该功能完全在 React 前端实现，无需后端改动。核心流程：监听 `mouseup` 事件 → 检测选区 → 定位并显示工具栏 → 用户点击 Action → 构造消息调用已有的 `sendMessage` → 隐藏工具栏。

## Architecture

```mermaid
graph TD
    A[用户在 MessageList 中选中文字] --> B[mouseup 事件]
    B --> C{选区非空且在 Chat_Window 内?}
    C -- 否 --> D[不显示工具栏]
    C -- 是 --> E[计算 getBoundingClientRect 坐标]
    E --> F[视口边界适配]
    F --> G[SelectionToolbar 显示]
    G --> H{用户点击 Action}
    H --> I[构造消息: promptTemplate + selectedText]
    I --> J[调用 sessionStore.sendMessage]
    J --> K[隐藏工具栏 & 清除选区]
```

### 组件层次

```
ChatWindow
├── MessageList          ← 监听 mouseup 事件
│   └── MessageItem
└── SelectionToolbar     ← 新增，position: fixed 浮动层
```

`SelectionToolbar` 挂载在 `ChatWindow` 内，通过 `position: fixed` 脱离文档流，不影响现有布局。

## Components and Interfaces

### SelectionToolbar 组件

```typescript
interface SelectionToolbarProps {
  position: { x: number; y: number } | null  // null 表示隐藏
  selectedText: string
  onAction: (promptTemplate: string, selectedText: string) => void
  disabled: boolean  // 无活跃 Session 时禁用
}
```

### Action 配置

```typescript
interface ActionConfig {
  id: string
  label: string
  promptTemplate: string
}

// 集中配置，新增 Action 只需在此添加
const TOOLBAR_ACTIONS: ActionConfig[] = [
  { id: 'explain', label: '解释', promptTemplate: '请解释以下内容：' },
  { id: 'translate', label: '翻译', promptTemplate: '请将以下内容翻译成中文：' },
]
```

### useSelectionToolbar Hook

封装选区检测与定位逻辑，供 `MessageList` 使用：

```typescript
interface UseSelectionToolbarReturn {
  toolbarState: {
    position: { x: number; y: number } | null
    selectedText: string
  }
  hideToolbar: () => void
}

function useSelectionToolbar(containerRef: RefObject<HTMLElement>): UseSelectionToolbarReturn
```

Hook 内部逻辑：
1. 在 `document` 上监听 `mouseup`
2. 检查 `window.getSelection()` 是否非空
3. 检查选区是否在 `containerRef` 元素内（`container.contains(anchorNode)`）
4. 调用 `getBoundingClientRect()` 获取选区位置
5. 执行视口边界适配计算
6. 在 `document` 上监听 `mousedown` 以隐藏工具栏（点击其他区域）

### 视口适配算法

```
toolbarWidth ≈ 120px（两个按钮）
toolbarHeight ≈ 36px

默认位置：选区上方
  x = rect.left + rect.width / 2 - toolbarWidth / 2
  y = rect.top - toolbarHeight - 8

右边界溢出：x = viewport.width - toolbarWidth - 8
左边界溢出：x = 8
上边界溢出（y < 0）：y = rect.bottom + 8（改为显示在选区下方）
```

## Data Models

本功能不引入新的持久化数据模型，所有状态均为组件级瞬态状态。

### 工具栏状态（组件内 useState）

```typescript
interface ToolbarState {
  position: { x: number; y: number } | null  // null = 隐藏
  selectedText: string
}
```

### Action 消息格式

发送给 AI 的消息内容格式（纯字符串拼接，无新类型）：

```
{promptTemplate}\n\n{selectedText}
```

示例：
```
请解释以下内容：

React 的 useEffect 钩子在组件挂载时执行一次副作用。
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: 非空选区触发工具栏显示

*For any* 非空文字选区，当 mouseup 事件发生在 Chat_Window 消息容器内时，工具栏的 position 状态应变为非 null 值。

**Validates: Requirements 1.1**

### Property 2: 点击外部隐藏工具栏

*For any* 处于可见状态的工具栏，当 mousedown 事件发生在工具栏和消息容器之外时，工具栏的 position 状态应变为 null。

**Validates: Requirements 1.2**

### Property 3: Action 消息格式正确

*For any* ActionConfig（含任意 promptTemplate）和任意非空 selectedText 字符串，构造出的消息内容应严格等于 `{promptTemplate}\n\n{selectedText}`。

**Validates: Requirements 2.1**

### Property 4: Action 触发后工具栏隐藏

*For any* 处于可见状态的工具栏，点击任意 Action 按钮后，工具栏的 position 状态应变为 null。

**Validates: Requirements 2.2**

### Property 5: 右边界溢出时向左偏移

*For any* 选区矩形和视口宽度，若默认计算的 x 坐标加上工具栏宽度超出视口右边界，则最终 x 坐标应被钳制使工具栏完整显示在视口内。

**Validates: Requirements 3.1**

### Property 6: 上边界溢出时翻转到选区下方

*For any* 选区矩形，若默认计算的 y 坐标（选区上方）小于 0，则最终 y 坐标应改为选区下方位置（rect.bottom + offset）。

**Validates: Requirements 3.2**

### Property 7: 按钮数量与配置项数量一致

*For any* ActionConfig 数组，SelectionToolbar 渲染出的 Action 按钮数量应等于配置数组的长度。

**Validates: Requirements 4.2**

## Error Handling

| 场景 | 处理方式 |
|------|----------|
| `activeSessionId` 为 null | 所有 Action 按钮设置 `disabled`，阻止点击 |
| `window.getSelection()` 返回 null | 不显示工具栏，静默忽略 |
| 选区 `toString()` 为空字符串或纯空白 | 不显示工具栏 |
| 选区节点不在消息容器内（如在 InputArea 中） | 不显示工具栏 |
| `sendMessage` 调用时正在流式输出 | `isStreaming` 为 true 时 InputArea 已禁用，但工具栏 Action 仍可触发（`sendMessage` 内部会等待或忽略，与现有行为一致） |
| `getBoundingClientRect()` 返回零尺寸矩形 | 使用默认位置 `{ x: 0, y: 0 }`，不崩溃 |

## Testing Strategy

### 双轨测试方法

**单元测试**（具体示例与边界条件）：
- 渲染 `SelectionToolbar`，验证「解释」和「翻译」两个按钮存在（Requirements 1.4）
- 渲染 `SelectionToolbar` 并传入 `disabled=true`，验证所有按钮有 `disabled` 属性（Requirements 2.3）
- 验证 `TOOLBAR_ACTIONS` 配置中「解释」和「翻译」的 `promptTemplate` 值正确（Requirements 2.4, 2.5）
- 渲染 `SelectionToolbar`，验证根元素 `style.position === 'fixed'`（Requirements 3.3）
- 模拟 InputArea 内的选区，验证工具栏不显示（Requirements 1.3，edge case）

**属性测试**（普遍性规则，使用 fast-check）：
- Property 1：非空选区触发显示
- Property 2：外部点击隐藏
- Property 3：消息格式构造
- Property 4：Action 触发后隐藏
- Property 5：右边界钳制算法
- Property 6：上边界翻转算法
- Property 7：按钮数量与配置一致

### 属性测试配置

使用 **fast-check**（TypeScript 生态主流 PBT 库）。

每个属性测试最少运行 **100 次**迭代。

每个属性测试用注释标注对应设计属性：

```typescript
// Feature: text-selection-toolbar, Property 3: Action 消息格式正确
fc.assert(fc.property(
  fc.record({ id: fc.string(), label: fc.string(), promptTemplate: fc.string() }),
  fc.string({ minLength: 1 }),
  (action, selectedText) => {
    const result = buildActionMessage(action.promptTemplate, selectedText)
    return result === `${action.promptTemplate}\n\n${selectedText}`
  }
), { numRuns: 100 })
```

### 可测试的纯函数提取

为便于测试，以下逻辑应提取为纯函数：

```typescript
// 消息构造（Property 3）
function buildActionMessage(promptTemplate: string, selectedText: string): string

// 工具栏定位计算（Property 5, 6）
function calculateToolbarPosition(
  selectionRect: DOMRect,
  toolbarSize: { width: number; height: number },
  viewport: { width: number; height: number }
): { x: number; y: number }
```

这两个函数无副作用，可直接在 Vitest + fast-check 中测试，无需 DOM 环境。
