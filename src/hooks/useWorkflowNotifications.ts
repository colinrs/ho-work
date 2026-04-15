import { useEffect } from 'react'
import { API_BASE } from '../config'

interface WorkflowNotification {
  type: string
  workflowId: string
  workflowName: string
  status: 'completed' | 'failed'
  nodeCount?: number
  errorMessage?: string
}

/**
 * Subscribe to workflow completion/failure notifications via SSE.
 * Shows Web Notification API alerts when the app is in background.
 */
export function useWorkflowNotifications() {
  useEffect(() => {
    // Request permission once
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {})
    }

    const es = new EventSource(`${API_BASE}/workflows/notifications`)

    es.onmessage = (e) => {
      try {
        const data: WorkflowNotification = JSON.parse(e.data)
        if (data.type !== 'workflow_notification') return

        if (!('Notification' in window) || Notification.permission !== 'granted') return

        const isCompleted = data.status === 'completed'
        const title = isCompleted
          ? `✅ 工作流完成`
          : `❌ 工作流失败`

        const body = isCompleted
          ? `${data.workflowName} 已成功完成（${data.nodeCount ?? 0} 个节点）`
          : `${data.workflowName} 执行失败：${data.errorMessage ?? '未知错误'}`

        new Notification(title, {
          body,
          icon: '/tauri.svg',
          tag: data.workflowId,
        })
      } catch { /* ignore malformed events */ }
    }

    es.onerror = () => {
      // SSE reconnects automatically
    }

    return () => es.close()
  }, [])
}
