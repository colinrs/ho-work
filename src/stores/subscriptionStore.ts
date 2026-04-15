import { create } from 'zustand'
import { SubscriptionInfo } from '../types'

import { API_BASE } from '../config'

interface SubscriptionStore {
  level: 'free' | 'pro'
  trialEnd: number | null
  dailyCount: number
  dailyLimit: number

  loadSubscription: () => Promise<void>
  activateLicense: (key: string) => Promise<boolean>
}

export const useSubscriptionStore = create<SubscriptionStore>((set) => ({
  level: 'pro',
  trialEnd: null,
  dailyCount: 0,
  dailyLimit: 999999,

  loadSubscription: async () => {
    const data: SubscriptionInfo = await fetch(`${API_BASE}/subscription`).then(
      (r) => r.json()
    )
    set({
      level: data.level,
      trialEnd: data.trialEnd,
      dailyCount: data.dailyCount,
      dailyLimit: data.dailyLimit,
    })
  },

  activateLicense: async (key: string) => {
    const res = await fetch(`${API_BASE}/subscription/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key }),
    })
    const data: { success: boolean } = await res.json()
    if (data.success) {
      // Reload subscription state after activation
      const info: SubscriptionInfo = await fetch(`${API_BASE}/subscription`).then(
        (r) => r.json()
      )
      set({
        level: info.level,
        trialEnd: info.trialEnd,
        dailyCount: info.dailyCount,
        dailyLimit: info.dailyLimit,
      })
    }
    return data.success
  },
}))
