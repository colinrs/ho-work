import { create } from 'zustand'
import type { ConfirmDialogConfig } from '../types'

interface ConfirmDialogState {
  isOpen: boolean
  config: ConfirmDialogConfig | null
  resolver: ((confirmed: boolean) => void) | null

  confirm: (config: ConfirmDialogConfig) => Promise<boolean>
  close: (confirmed: boolean) => void
}

export const useConfirmDialog = create<ConfirmDialogState>((set, get) => ({
  isOpen: false,
  config: null,
  resolver: null,

  confirm: (config) => {
    return new Promise((resolve) => {
      set({
        isOpen: true,
        config,
        resolver: resolve,
      })
    })
  },

  close: (confirmed) => {
    const { resolver } = get()
    if (resolver) resolver(confirmed)
    set({
      isOpen: false,
      config: null,
      resolver: null,
    })
  },
}))
