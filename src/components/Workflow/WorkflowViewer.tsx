import { useMemo } from 'react'
import {
  ReactFlow,
  Background,
  Handle,
  Position,
  MarkerType,
  type Node,
  type Edge,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import type { WorkflowGraph } from '../../types'
import type { NodeRunStatus } from '../../stores/workflowStore'

// ── Node status color map ──────────────────────────────────────────

type RunStatus = NodeRunStatus | 'pending'

const STATUS_STYLE: Record<RunStatus, { border: string; bg: string; text: string; dot?: string }> = {
  pending: { border: 'border-slate-300 dark:border-slate-600', bg: 'bg-white dark:bg-slate-800', text: 'text-slate-600 dark:text-slate-300' },
  running: { border: 'border-blue-400', bg: 'bg-blue-50 dark:bg-blue-900/30', text: 'text-blue-700 dark:text-blue-300', dot: 'bg-blue-400 animate-pulse' },
  completed: { border: 'border-green-400', bg: 'bg-green-50 dark:bg-green-900/30', text: 'text-green-700 dark:text-green-300', dot: 'bg-green-400' },
  failed: { border: 'border-red-400', bg: 'bg-red-50 dark:bg-red-900/30', text: 'text-red-700 dark:text-red-300', dot: 'bg-red-400' },
  skipped: { border: 'border-slate-300 dark:border-slate-600', bg: 'bg-slate-50 dark:bg-slate-800', text: 'text-slate-400 dark:text-slate-500', dot: 'bg-slate-300' },
}

// ── Custom node types ──────────────────────────────────────────────

interface WFNodeData extends Record<string, unknown> {
  label: string
  nodeType: string
  agentType?: string
  runStatus: RunStatus
}

type WFNode = Node<WFNodeData, 'workflowNode'>

function WorkflowNodeComponent({ data }: NodeProps<WFNode>) {
  const style = STATUS_STYLE[data.runStatus as RunStatus] ?? STATUS_STYLE.pending
  const isStart = data.nodeType === 'start'
  const isEnd = data.nodeType === 'end'
  const isDiamond = data.nodeType === 'decision'

  if (isDiamond) {
    return (
      <div className="relative flex items-center justify-center">
        <Handle type="target" position={Position.Top} className="!bg-slate-400 !border-0 !w-2 !h-2" />
        <div
          className={`w-20 h-20 rotate-45 border-2 ${style.border} ${style.bg} flex items-center justify-center shadow-sm`}
        >
          <span className={`-rotate-45 text-[9px] font-medium text-center leading-tight px-1 ${style.text}`}>
            {String(data.label)}
          </span>
        </div>
        <Handle type="source" position={Position.Bottom} className="!bg-slate-400 !border-0 !w-2 !h-2" />
      </div>
    )
  }

  return (
    <div
      className={`min-w-[120px] max-w-[160px] border-2 ${style.border} ${style.bg} rounded-xl px-3 py-2 shadow-sm`}
    >
      {!isStart && <Handle type="target" position={Position.Top} className="!bg-slate-400 !border-0 !w-2 !h-2" />}

      <div className="flex items-center gap-1.5">
        {style.dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} />}
        <span className={`text-xs font-semibold truncate ${style.text}`}>{String(data.label)}</span>
      </div>

      {data.agentType && (
        <div className="mt-0.5 text-[9px] text-slate-400 dark:text-slate-500 truncate">
          {String(data.agentType)}
        </div>
      )}

      {!isEnd && <Handle type="source" position={Position.Bottom} className="!bg-slate-400 !border-0 !w-2 !h-2" />}
    </div>
  )
}

const nodeTypes: NodeTypes = { workflowNode: WorkflowNodeComponent }

// ── Props & Component ──────────────────────────────────────────────

interface WorkflowViewerProps {
  graph: WorkflowGraph
  nodeStatuses?: Record<string, RunStatus>
  className?: string
}

export function WorkflowViewer({ graph, nodeStatuses = {}, className = '' }: WorkflowViewerProps) {
  const { nodes, edges } = useMemo(() => {
    // Simple layered layout: BFS level assignment
    const inDegree = new Map(graph.nodes.map((n) => [n.id, 0]))
    const children = new Map<string, string[]>()

    for (const edge of graph.edges) {
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1)
      if (!children.has(edge.source)) children.set(edge.source, [])
      children.get(edge.source)!.push(edge.target)
    }

    const levels = new Map<string, number>()
    const bfsQueue: string[] = []
    for (const [id, deg] of inDegree) {
      if (deg === 0) { bfsQueue.push(id); levels.set(id, 0) }
    }

    while (bfsQueue.length > 0) {
      const id = bfsQueue.shift()!
      const lvl = levels.get(id) ?? 0
      for (const child of children.get(id) ?? []) {
        const newLvl = lvl + 1
        if (!levels.has(child) || levels.get(child)! < newLvl) {
          levels.set(child, newLvl)
        }
        inDegree.set(child, (inDegree.get(child) ?? 1) - 1)
        if (inDegree.get(child) === 0) bfsQueue.push(child)
      }
    }

    // Group nodes by level
    const byLevel = new Map<number, string[]>()
    for (const [id, lvl] of levels) {
      if (!byLevel.has(lvl)) byLevel.set(lvl, [])
      byLevel.get(lvl)!.push(id)
    }

    const X_GAP = 200
    const Y_GAP = 120

    const rfNodes: Node[] = graph.nodes.map((n) => {
      const lvl = levels.get(n.id) ?? 0
      const siblings = byLevel.get(lvl) ?? [n.id]
      const idx = siblings.indexOf(n.id)
      const totalWidth = (siblings.length - 1) * X_GAP
      const x = idx * X_GAP - totalWidth / 2

      const nodeData: WFNodeData = {
        label: n.label,
        nodeType: n.type,
        agentType: n.data?.agentType,
        runStatus: nodeStatuses[n.id] ?? 'pending',
      }

      return {
        id: n.id,
        type: 'workflowNode',
        position: { x, y: lvl * Y_GAP },
        data: nodeData,
        draggable: false,
        selectable: false,
      }
    })

    const rfEdges: Edge[] = graph.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.label,
      animated: nodeStatuses[e.source] === 'running',
      style: { stroke: '#94a3b8', strokeWidth: 1.5 },
      markerEnd: { type: MarkerType.ArrowClosed, color: '#94a3b8', width: 14, height: 14 },
      labelStyle: { fontSize: 10, fill: '#94a3b8' },
      labelBgStyle: { fill: 'transparent' },
    }))

    return { nodes: rfNodes, edges: rfEdges }
  }, [graph, nodeStatuses])

  return (
    <div className={`w-full h-full ${className}`}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.3, maxZoom: 1.2 }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        panOnDrag
        zoomOnScroll
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#e2e8f0" gap={20} size={1} />
      </ReactFlow>
    </div>
  )
}
