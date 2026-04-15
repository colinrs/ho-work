import { Router } from 'express'
import { sandboxService } from './sandbox.service.js'

export const sandboxRouter = Router()

// GET /api/sandbox/permissions — get all permissions
sandboxRouter.get('/permissions', (_req, res) => {
  res.json({
    filePermissions: sandboxService.getFilePermissions(),
    domainPermissions: sandboxService.getDomainPermissions(),
    appPermissions: sandboxService.getAppPermissions(),
  })
})

// PUT /api/sandbox/file-permissions — update file permissions
sandboxRouter.put('/file-permissions', (req, res) => {
  const { paths } = req.body as { paths: string[] }
  if (!Array.isArray(paths)) {
    return res.status(400).json({ error: 'paths must be an array of strings' })
  }
  // Clear existing and set new permissions
  const current = sandboxService.getFilePermissions()
  for (const p of current) {
    sandboxService.removeFilePermission(p)
  }
  for (const p of paths) {
    sandboxService.addFilePermission(p)
  }
  res.json({ filePermissions: sandboxService.getFilePermissions() })
})

// PUT /api/sandbox/domain-permissions — update domain permissions
sandboxRouter.put('/domain-permissions', (req, res) => {
  const { domains } = req.body as { domains: string[] }
  if (!Array.isArray(domains)) {
    return res.status(400).json({ error: 'domains must be an array of strings' })
  }
  const current = sandboxService.getDomainPermissions()
  for (const d of current) {
    sandboxService.removeDomainPermission(d)
  }
  for (const d of domains) {
    sandboxService.addDomainPermission(d)
  }
  res.json({ domainPermissions: sandboxService.getDomainPermissions() })
})

// PUT /api/sandbox/app-permissions — update app permissions
sandboxRouter.put('/app-permissions', (req, res) => {
  const { apps } = req.body as { apps: string[] }
  if (!Array.isArray(apps)) {
    return res.status(400).json({ error: 'apps must be an array of strings' })
  }
  const current = sandboxService.getAppPermissions()
  for (const a of current) {
    sandboxService.removeAppPermission(a)
  }
  for (const a of apps) {
    sandboxService.addAppPermission(a)
  }
  res.json({ appPermissions: sandboxService.getAppPermissions() })
})

// POST /api/sandbox/check-path — check path accessibility
sandboxRouter.post('/check-path', (req, res) => {
  const { path: targetPath } = req.body as { path: string }
  if (!targetPath || typeof targetPath !== 'string') {
    return res.status(400).json({ error: 'path must be a non-empty string' })
  }

  // First check sandbox authorization
  const sandboxCheck = sandboxService.checkFilePath(targetPath)
  if (!sandboxCheck.allowed) {
    return res.json(sandboxCheck)
  }

  // Then check OS-level accessibility
  const accessCheck = sandboxService.checkPathAccessibility(targetPath)
  res.json(accessCheck)
})
