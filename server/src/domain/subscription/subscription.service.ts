/**
 * Subscription Service — V2.0 Stub
 *
 * All users get full Pro access for free.
 * The interface is preserved for future paid-tier activation;
 * only the internals of getLevel() and checkQuota() need to change.
 */
export const subscriptionService = {
  getLevel(): 'free' | 'pro' {
    return 'pro'
  },

  isTrialActive(): boolean {
    return true
  },

  checkQuota(_sessionId: string): { allowed: boolean; message?: string } {
    return { allowed: true }
  },

  incrementDailyCount(): void {
    /* no-op */
  },

  getDailyCount(): number {
    return 0
  },

  validateLicenseKey(_key: string): boolean {
    return true
  },

  activateLicense(_key: string): void {
    /* no-op */
  },
}
