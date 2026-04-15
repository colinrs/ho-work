import { create } from 'zustand'

export type ArtifactType = 'text' | 'code' | 'image' | 'pdf' | 'other'

export interface Artifact {
  id: string
  sessionId: string
  filename: string
  path: string
  content?: string
  type: ArtifactType
  createdAt: number
}

interface ArtifactStore {
  artifacts: Record<string, Artifact[]>
  addArtifact: (sessionId: string, artifact: Artifact) => void
  clearSession: (sessionId: string) => void
}

function guessType(filename: string): ArtifactType {
  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'image'
  if (ext === 'pdf') return 'pdf'
  if (['txt', 'md', 'py', 'js', 'ts', 'tsx', 'jsx', 'json', 'yaml', 'yml', 'sh', 'rs', 'go', 'java', 'cpp', 'c', 'h', 'css', 'html', 'xml', 'toml'].includes(ext)) return 'code'
  return 'other'
}

export function makeArtifact(sessionId: string, path: string, content?: string): Artifact {
  const filename = path.split('/').pop() ?? path
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    sessionId,
    filename,
    path,
    content,
    type: guessType(filename),
    createdAt: Date.now(),
  }
}

export const useArtifactStore = create<ArtifactStore>((set) => ({
  artifacts: {},

  addArtifact: (sessionId, artifact) =>
    set((s) => {
      const existing = s.artifacts[sessionId] ?? []
      // Deduplicate by path
      const filtered = existing.filter((a) => a.path !== artifact.path)
      return { artifacts: { ...s.artifacts, [sessionId]: [...filtered, artifact] } }
    }),

  clearSession: (sessionId) =>
    set((s) => {
      const updated = { ...s.artifacts }
      delete updated[sessionId]
      return { artifacts: updated }
    }),
}))
