# Implementation Plan: Text Selection Toolbar

## Overview

纯前端实现，新增 `SelectionToolbar` 组件、`useSelectionToolbar` Hook 及两个可测试纯函数，集成到现有 `ChatWindow` / `MessageList` 中，无需后端改动。

## Tasks

- [x] 1. 提取纯函数并建立 Action 配置
  - [x] 1.1 创建 `src/utils/selectionToolbar.ts`，实现 `buildActionMessage` 和 `calculateToolbarPosition` 两个纯函数，以及 `TOOLBAR_ACTIONS` 配置数组
    - `buildActionMessage(promptTemplate, selectedText): string` — 拼接格式为 `{promptTemplate}\n\n{selectedText}`
    - `calculateToolbarPosition(selectionRect, toolbarSize, viewport): {x, y}` — 含右边界钳制与上边界翻转逻辑
    - `TOOLBAR_ACTIONS: ActionConfig[]` — 包含「解释」和「翻译」两项
    - _Requirements: 2.1, 2.4, 2.5, 3.1, 3.2, 4.1, 4.3_

  - [ ]* 1.2 为 `buildActionMessage` 编写属性测试
    - **Property 3: Action 消息格式正确**
    - **Validates: Requirements 2.1**

  - [ ]* 1.3 为 `calculateToolbarPosition` 编写属性测试
    - **Property 5: 右边界溢出时向左偏移**
    - **Property 6: 上边界溢出时翻转到选区下方**
    - **Validates: Requirements 3.1, 3.2**

- [x] 2. 实现 `SelectionToolbar` 组件
  - [x] 2.1 创建 `src/components/Chat/SelectionToolbar.tsx`
    - 接受 `position`、`selectedText`、`onAction`、`disabled` props（见设计文档接口定义）
    - 根据 `TOOLBAR_ACTIONS` 动态渲染按钮，`position: fixed` 定位
    - `position` 为 null 时不渲染（返回 null）
    - _Requirements: 1.4, 1.5, 2.3, 3.3, 4.2_

  - [ ]* 2.2 为 `SelectionToolbar` 编写单元测试
    - 验证「解释」和「翻译」按钮存在
    - 验证 `disabled=true` 时所有按钮有 disabled 属性
    - 验证根元素 `style.position === 'fixed'`
    - _Requirements: 1.4, 2.3, 3.3_

  - [ ]* 2.3 为按钮数量与配置一致性编写属性测试
    - **Property 7: 按钮数量与配置项数量一致**
    - **Validates: Requirements 4.2**

- [x] 3. 实现 `useSelectionToolbar` Hook
  - [x] 3.1 创建 `src/hooks/useSelectionToolbar.ts`
    - 在 `document` 上监听 `mouseup`，检测 `window.getSelection()` 是否非空且在 `containerRef` 内
    - 排除 InputArea 内的选区（检查 anchorNode 是否在容器内）
    - 调用 `calculateToolbarPosition` 计算坐标，更新 `toolbarState`
    - 在 `document` 上监听 `mousedown` 以隐藏工具栏（点击外部区域）
    - 处理 `getSelection()` 返回 null、选区为空白、`getBoundingClientRect()` 返回零尺寸等边界情况
    - _Requirements: 1.1, 1.2, 1.3, 3.3_

  - [ ]* 3.2 为 Hook 编写单元测试
    - 模拟 InputArea 内的选区，验证工具栏不显示（edge case）
    - _Requirements: 1.3_

- [x] 4. 集成到 ChatWindow 和 MessageList
  - [x] 4.1 修改 `src/components/Chat/MessageList.tsx`，添加 `containerRef` 并传给 `useSelectionToolbar` Hook，将 `toolbarState` 和 `hideToolbar` 向上传递（或直接在 ChatWindow 层使用）
    - _Requirements: 1.1, 1.2_

  - [x] 4.2 修改 `src/components/Chat/ChatWindow.tsx`，引入 `SelectionToolbar` 组件
    - 从 `sessionStore` 获取 `activeSessionId` 和 `sendMessage`
    - 点击 Action 时调用 `buildActionMessage` 构造消息，再调用 `sendMessage`，最后调用 `hideToolbar` 并清除选区（`window.getSelection().removeAllRanges()`）
    - `activeSessionId` 为 null 时传入 `disabled=true`
    - _Requirements: 2.1, 2.2, 2.3_

- [x] 5. Checkpoint — 确保所有测试通过
  - 运行 `vitest --run`，确保所有测试通过，如有问题请向用户说明。

## Notes

- 标有 `*` 的子任务为可选测试任务，可跳过以加快 MVP 进度
- 纯函数（`buildActionMessage`、`calculateToolbarPosition`）无需 DOM 环境，可直接用 Vitest + fast-check 测试
- 属性测试每个最少运行 100 次迭代（`{ numRuns: 100 }`）
- 每个属性测试用注释标注对应设计属性编号
