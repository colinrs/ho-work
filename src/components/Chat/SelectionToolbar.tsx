import { TOOLBAR_ACTIONS } from '../../utils/selectionToolbar'

interface SelectionToolbarProps {
  position: { x: number; y: number } | null
  selectedText: string
  onAction: (promptTemplate: string, selectedText: string) => void
  disabled: boolean
}

export function SelectionToolbar({ position, selectedText, onAction, disabled }: SelectionToolbarProps) {
  if (position === null) return null

  return (
    <div
      data-selection-toolbar="true"
      style={{ position: 'fixed', left: position.x, top: position.y, zIndex: 9999 }}
      className="flex items-center gap-0.5 px-1 py-1 rounded-lg shadow-xl bg-slate-800 dark:bg-slate-900 border border-slate-700/80 backdrop-blur-sm"
    >
      {TOOLBAR_ACTIONS.map((action) => (
        <button
          key={action.id}
          disabled={disabled}
          onClick={() => onAction(action.promptTemplate, selectedText)}
          className="px-2.5 py-1 text-xs font-medium text-slate-200 rounded-md hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-150 cursor-pointer"
        >
          {action.label}
        </button>
      ))}
    </div>
  )
}
