import { useEffect, useRef } from 'react'
import { useConfirmDialog } from '../../stores/confirmDialogStore'
import type { ConfirmDialogVariant } from '../../types'

const variantStyles: Record<ConfirmDialogVariant, { icon: string; iconColor: string; confirmBtn: string }> = {
  danger: {
    icon: 'bg-red-100 dark:bg-red-900/30',
    iconColor: 'text-red-600 dark:text-red-400',
    confirmBtn: 'bg-red-600 hover:bg-red-700 dark:hover:bg-red-500 text-white',
  },
  warning: {
    icon: 'bg-amber-100 dark:bg-amber-900/30',
    iconColor: 'text-amber-600 dark:text-amber-400',
    confirmBtn: 'bg-amber-600 hover:bg-amber-700 dark:hover:bg-amber-500 text-white',
  },
  info: {
    icon: 'bg-blue-100 dark:bg-blue-900/30',
    iconColor: 'text-blue-600 dark:text-blue-400',
    confirmBtn: 'bg-blue-600 hover:bg-blue-700 dark:hover:bg-blue-500 text-white',
  },
}

function DialogIcon({ variant }: { variant: ConfirmDialogVariant }) {
  const iconClass = 'w-5 h-5'
  
  if (variant === 'info') {
    return (
      <svg className={iconClass} fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    )
  }
  
  return (
    <svg className={iconClass} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
    </svg>
  )
}

export function ConfirmDialog() {
  const { isOpen, config, close } = useConfirmDialog()
  const confirmBtnRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  const variant = config?.variant || 'danger'
  const styles = variantStyles[variant]

  useEffect(() => {
    if (!isOpen) return

    confirmBtnRef.current?.focus()

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(false)
      
      if (e.key === 'Tab' && dialogRef.current) {
        const focusableElements = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        )
        const firstEl = focusableElements[0]
        const lastEl = focusableElements[focusableElements.length - 1]

        if (e.shiftKey && document.activeElement === firstEl) {
          e.preventDefault()
          lastEl?.focus()
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault()
          firstEl?.focus()
        }
      }
    }

    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, close])

  if (!isOpen || !config) return null

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={(e) => e.target === e.currentTarget && close(false)}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        aria-describedby="dialog-description"
        className="bg-white dark:bg-slate-800 rounded-xl shadow-2xl w-full max-w-md mx-4 overflow-hidden border border-slate-200/60 dark:border-slate-700/60 animate-in zoom-in-95 fade-in duration-200"
      >
        <div className="px-5 py-5 flex gap-4">
          <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${styles.icon}`}>
            <span className={styles.iconColor}>
              <DialogIcon variant={variant} />
            </span>
          </div>

          <div className="flex-1">
            <h2 id="dialog-title" className="text-base font-semibold text-slate-800 dark:text-slate-100">
              {config.title}
            </h2>
            <p id="dialog-description" className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {config.message}
            </p>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-end gap-2">
          <button
            onClick={() => close(false)}
            className="px-4 py-1.5 text-sm font-medium rounded-lg text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors cursor-pointer"
          >
            {config.cancelLabel || '取消'}
          </button>
          <button
            ref={confirmBtnRef}
            onClick={() => close(true)}
            className={`px-4 py-1.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${styles.confirmBtn}`}
          >
            {config.confirmLabel || '确认'}
          </button>
        </div>
      </div>
    </div>
  )
}
