import { Router } from 'express'
import { subscriptionService } from './subscription.service.js'

export const subscriptionRouter = Router()

// GET /api/subscription — returns current subscription status
subscriptionRouter.get('/', (_req, res) => {
  res.json({
    level: subscriptionService.getLevel(),
    trialEnd: null,
    dailyCount: subscriptionService.getDailyCount(),
    dailyLimit: Infinity,
  })
})

// POST /api/subscription/activate — activate a license key
subscriptionRouter.post('/activate', (req, res) => {
  const { key } = req.body as { key: string }
  if (!key || typeof key !== 'string') {
    return res.status(400).json({ error: 'key must be a non-empty string' })
  }
  subscriptionService.activateLicense(key)
  res.json({ success: true })
})
