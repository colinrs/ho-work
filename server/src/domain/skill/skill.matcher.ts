import type { Skill } from './skill.entity.js'

/** Split text into unigram tokens, handling CJK characters individually */
function tokenize(text: string): string[] {
  const tokens: string[] = []
  for (const part of text.toLowerCase().split(/\s+/)) {
    if (!part) continue
    // Split CJK characters individually; keep non-CJK runs as single tokens
    const segments = part.split(
      /(?<=[\u4e00-\u9fa5])(?=[\u4e00-\u9fa5])|(?<=[\u4e00-\u9fa5])(?=[^\u4e00-\u9fa5])|(?<=[^\u4e00-\u9fa5])(?=[\u4e00-\u9fa5])/,
    )
    tokens.push(...segments.filter(s => s.length >= 1))
  }
  return tokens
}

/** Generate consecutive 2-character bigrams from CJK unigrams */
function cjkBigrams(tokens: string[]): string[] {
  const cjkOnly = tokens.filter(t => /^[\u4e00-\u9fa5]$/.test(t))
  const bigrams: string[] = []
  for (let i = 0; i < cjkOnly.length - 1; i++) {
    bigrams.push(cjkOnly[i] + cjkOnly[i + 1])
  }
  return bigrams
}

/** Score a single skill against the query tokens + bigrams */
function scoreSkill(skill: Skill, tokens: string[], bigrams: string[]): number {
  if (tokens.length === 0 && bigrams.length === 0) return 0
  const all = [...tokens, ...bigrams]
  let score = 0

  if (skill.triggerCommand) {
    const tc = skill.triggerCommand.toLowerCase()
    if (all.some(t => tc.includes(t))) score += 10
  }
  if (all.some(t => skill.name.toLowerCase().includes(t))) score += 6
  if (skill.tags.some(tag => all.some(t => tag.toLowerCase().includes(t)))) score += 4
  if (skill.description && all.some(t => skill.description!.toLowerCase().includes(t))) score += 2
  if (skill.exampleInputs.some(ex => all.some(t => ex.toLowerCase().includes(t)))) score += 1

  return score
}

/**
 * Return the top-K skills most relevant to the user query.
 * Skills scoring 0 are excluded entirely.
 */
export function matchSkills(skills: Skill[], query: string, topK = 5): Skill[] {
  if (!query.trim() || skills.length === 0) return []

  const tokens = tokenize(query)
  const bigrams = cjkBigrams(tokens)

  return skills
    .map(skill => ({ skill, score: scoreSkill(skill, tokens, bigrams) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(({ skill }) => skill)
}
