import { useCallback, useEffect, useState, type RefObject } from 'react'
import { calculateToolbarPosition } from '../utils/selectionToolbar'

interface ToolbarState {
  position: { x: number; y: number } | null
  selectedText: string
}

interface UseSelectionToolbarReturn {
  toolbarState: ToolbarState
  hideToolbar: () => void
}

export function useSelectionToolbar(
  containerRef: RefObject<HTMLElement | null>
): UseSelectionToolbarReturn {
  const [toolbarState, setToolbarState] = useState<ToolbarState>({
    position: null,
    selectedText: '',
  })

  const hideToolbar = useCallback(() => {
    setToolbarState({ position: null, selectedText: '' })
  }, [])

  useEffect(() => {
    const handleMouseUp = () => {
      const selection = window.getSelection()

      // 1. No selection or empty text
      if (!selection || selection.toString().trim() === '') return

      const container = containerRef.current
      if (!container) return

      // 2. Selection must be inside the container (excludes InputArea)
      if (!container.contains(selection.anchorNode)) return

      // 3. Get bounding rect of the selection range
      const range = selection.getRangeAt(0)
      const rect = range.getBoundingClientRect()

      // 4. Ignore zero-size rects
      if (rect.width === 0 && rect.height === 0) return

      // 5. Calculate position with viewport clamping
      const position = calculateToolbarPosition(
        rect,
        { width: 120, height: 36 },
        { width: window.innerWidth, height: window.innerHeight }
      )

      // 6. Update state
      setToolbarState({ position, selectedText: selection.toString().trim() })
    }

    const handleMouseDown = (event: MouseEvent) => {
      // Don't hide if the click is inside the toolbar itself
      const target = event.target as Element
      if (target.closest('[data-selection-toolbar]')) return
      hideToolbar()
    }

    document.addEventListener('mouseup', handleMouseUp)
    document.addEventListener('mousedown', handleMouseDown)

    return () => {
      document.removeEventListener('mouseup', handleMouseUp)
      document.removeEventListener('mousedown', handleMouseDown)
    }
  }, [containerRef, hideToolbar])

  return { toolbarState, hideToolbar }
}
