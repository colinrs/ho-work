import { createPortal } from 'react-dom'
import { useToastStore } from '../../stores/toastStore'
import { Toast } from './Toast'

export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts)

  if (toasts.length === 0) return null

  return createPortal(
    <div
      aria-label="通知列表"
      className="fixed top-4 right-4 z-[100] flex flex-col gap-3 pointer-events-none"
    >
      {toasts.map((toast) => (
        <div key={toast.id} className="pointer-events-auto">
          <Toast toast={toast} />
        </div>
      ))}
    </div>,
    document.body
  )
}
