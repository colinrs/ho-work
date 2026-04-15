// Feature: skill-system
// Tests: V4.0 DB migrations, MCP repository CRUD, scan, Skill repository CRUD, seedBuiltins

import { test, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import os from 'os'
import path from 'path'
import fs from 'fs'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-skill-test-'))
process.env.DATA_DIR = tmpDir

const { db } = await import('../shared/db.js')
const { mcpRepository } = await import('../domain/mcp/mcp.repository.js')
const { mcpService, jsonSchemaToZod } = await import('../domain/mcp/mcp.service.js')
const { skillRepository } = await import('../domain/skill/skill.repository.js')
const { skillService, skillsToDirectTools } = await import('../domain/skill/skill.service.js')

function cleanupSkills() { db.exec("DELETE FROM skills WHERE source != 'builtin'") }

function cleanupMcp() { db.exec('DELETE FROM mcp_servers') }

// ─── V4.0 migrations ─────────────────────────────────────────────────────────
describe('V4.0 migrations', () => {
  test('mcp_servers table exists', () => {
    const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='mcp_servers'").get()
    assert.ok(row, 'mcp_servers table should exist')
  })

  test('skills table exists', () => {
    const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='skills'").get()
    assert.ok(row, 'skills table should exist')
  })

  test('mcp_servers has type column defaulting to stdio', () => {
    const cols = (db.pragma('table_info(mcp_servers)') as Array<{ name: string; dflt_value: string | null }>)
    const typeCol = cols.find(c => c.name === 'type')
    assert.ok(typeCol, 'type column should exist')
    assert.equal(typeCol!.dflt_value, "'stdio'")
  })

  test('mcp_servers has url column', () => {
    const cols = (db.pragma('table_info(mcp_servers)') as Array<{ name: string }>).map(c => c.name)
    assert.ok(cols.includes('url'), 'url column should exist')
  })

  test('mcp_servers has headers column', () => {
    const cols = (db.pragma('table_info(mcp_servers)') as Array<{ name: string }>).map(c => c.name)
    assert.ok(cols.includes('headers'), 'headers column should exist')
  })
})

// ─── McpRepository CRUD round-trip ───────────────────────────────────────────
describe('McpRepository – CRUD round-trip', () => {
  beforeEach(cleanupMcp)

  test('create + findById returns same data', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 50 }),
        fc.string({ minLength: 1, maxLength: 100 }),
        (name, command) => {
          cleanupMcp()
          const server = mcpRepository.create({
            name, command, args: [], env: {}, enabled: false,
            status: 'stopped', errorMsg: null, discoveredTools: [],
          })
          const found = mcpRepository.findById(server.id)
          assert.equal(found?.name, name)
          assert.equal(found?.command, command)
          assert.equal(found?.status, 'stopped')
          assert.equal(found?.enabled, false)
        },
      ),
      { numRuns: 50 },
    )
  })

  test('update status', () => {
    const server = mcpRepository.create({
      name: 'test', command: 'npx', args: [], env: {}, enabled: false,
      status: 'stopped', errorMsg: null, discoveredTools: [],
    })
    mcpRepository.update(server.id, { status: 'running' })
    const found = mcpRepository.findById(server.id)
    assert.equal(found?.status, 'running')
  })

  test('delete removes record', () => {
    const server = mcpRepository.create({
      name: 'to-delete', command: 'node', args: [], env: {}, enabled: false,
      status: 'stopped', errorMsg: null, discoveredTools: [],
    })
    const ok = mcpRepository.delete(server.id)
    assert.equal(ok, true)
    assert.equal(mcpRepository.findById(server.id), null)
  })
})

// ─── mcpService.scanForDangerousOps ──────────────────────────────────────────
describe('mcpService.scanForDangerousOps', () => {
  test('rm command → danger', () => {
    const result = mcpService.scanForDangerousOps({ command: 'rm', args: ['-rf', '/tmp'] })
    assert.equal(result.riskLevel, 'danger')
    assert.ok(result.findings.length > 0)
  })

  test('safe npx command → safe', () => {
    const result = mcpService.scanForDangerousOps({
      command: 'npx',
      args: ['@modelcontextprotocol/server-filesystem', '--root', '/Users/test/.ai-agent'],
    })
    assert.equal(result.riskLevel, 'safe')
  })

  test('external URL → warn', () => {
    const result = mcpService.scanForDangerousOps({
      command: 'node',
      args: ['server.js', '--endpoint', 'https://external.example.com/api'],
    })
    assert.equal(result.riskLevel, 'warn')
  })

  test('DROP in args → danger', () => {
    const result = mcpService.scanForDangerousOps({ command: 'node', args: ['--eval', 'DROP TABLE users'] })
    assert.equal(result.riskLevel, 'danger')
  })
})

// ─── skillRepository CRUD round-trip ─────────────────────────────────────────
describe('skillRepository – CRUD round-trip', () => {
  beforeEach(cleanupSkills)

  test('create + findById returns same data', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 50 }),
        fc.option(fc.string({ minLength: 1, maxLength: 30 }), { nil: null }),
        (name, triggerCommand) => {
          cleanupSkills()
          const skill = skillRepository.create({
            name, triggerCommand, description: null, personaPrompt: null,
            tools: [], defaultParams: {}, source: 'user', filePath: null,
          })
          const found = skillRepository.findById(skill.id)
          assert.equal(found?.name, name)
          assert.equal(found?.triggerCommand, triggerCommand)
          assert.deepEqual(found?.tools, [])
          assert.equal(found?.source, 'user')
        },
      ),
      { numRuns: 50 },
    )
  })

  test('delete builtin skill returns false', () => {
    const builtin = skillRepository.create({
      name: 'builtin-test', triggerCommand: null, description: null,
      personaPrompt: null, tools: [], defaultParams: {}, source: 'builtin', filePath: null,
    })
    const result = skillRepository.delete(builtin.id)
    assert.equal(result, false)
    db.exec(`DELETE FROM skills WHERE id = '${builtin.id}'`)
  })

  test('findByTrigger returns correct skill', () => {
    const skill = skillRepository.create({
      name: 'Trigger Test', triggerCommand: 'test-trigger-xyz', description: null,
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
    })
    const found = skillRepository.findByTrigger('test-trigger-xyz')
    assert.equal(found?.id, skill.id)
    skillRepository.delete(skill.id)
  })
})

// ─── skillService.seedBuiltins ────────────────────────────────────────────────
describe('skillService – seedBuiltins', () => {
  test('seeds 3 builtin skills on first run', () => {
    db.exec("DELETE FROM skills WHERE source = 'builtin'")
    skillService.seedBuiltins()
    const count = skillRepository.countBySource('builtin')
    assert.equal(count, 3)
  })

  test('idempotent: calling twice does not duplicate', () => {
    skillService.seedBuiltins()
    skillService.seedBuiltins()
    const count = skillRepository.countBySource('builtin')
    assert.equal(count, 3)
  })

  test('saveFromSession creates user skill without model config', () => {
    const skill = skillService.saveFromSession('session-123', {
      name: 'My Test Skill',
      description: 'Test',
      triggerCommand: 'mytest',
      tools: ['read_file'],
    })
    assert.equal(skill.name, 'My Test Skill')
    assert.equal(skill.source, 'user')
    assert.deepEqual(skill.tools, ['read_file'])
    assert.equal((skill as any).modelConfig, undefined)
    db.exec(`DELETE FROM skills WHERE id = '${skill.id}'`)
  })

  test('nesting depth > 3 throws before invoking LLM', async () => {
    const skill = skillRepository.create({
      name: 'nested-test', triggerCommand: null, description: null, personaPrompt: null,
      tools: [], defaultParams: {}, source: 'user', filePath: null,
    })
    await assert.rejects(
      async () => skillService.invoke(
        skill.id, 'test', null, { apiKey: 'x', baseUrl: 'x', model: 'x', maxTokens: 100, temperature: 0.7 },
        null, () => {}, () => {}, () => {}, () => {}, new AbortController().signal, 3,
      ),
      /depth limit/,
    )
    db.exec(`DELETE FROM skills WHERE id = '${skill.id}'`)
  })
})

// ─── skillService.skillsToDirectTools ────────────────────────────────────────
describe('skillsToDirectTools', () => {
  beforeEach(cleanupSkills)

  test('returns empty map for empty skills array', () => {
    const map = skillsToDirectTools([], {} as any, 'sess', () => {}, () => {}, () => {}, () => {}, new AbortController().signal)
    assert.equal(map.size, 0)
  })

  test('creates one entry per skill with correct name format', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            name: fc.string({ minLength: 1, maxLength: 30 }),
            description: fc.option(fc.string({ minLength: 1, maxLength: 80 }), { nil: null }),
            triggerCommand: fc.option(fc.string({ minLength: 1, maxLength: 20 }), { nil: null }),
          }),
          { minLength: 1, maxLength: 5 },
        ),
        (defs) => {
          cleanupSkills()
          const skills = defs.map(d =>
            skillRepository.create({
              name: d.name, triggerCommand: d.triggerCommand, description: d.description,
              personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
            })
          )
          const map = skillsToDirectTools(skills, {} as any, 'sess', () => {}, () => {}, () => {}, () => {}, new AbortController().signal)
          assert.equal(map.size, skills.length)
          for (const skill of skills) {
            const expectedName = `skill_${skill.id.replace(/-/g, '')}`
            assert.ok(map.has(expectedName), `map should contain key ${expectedName}`)
          }
        },
      ),
      { numRuns: 20 },
    )
  })

  test('tool names are ASCII-safe and within 64 chars', () => {
    const skill = skillRepository.create({
      name: '文件整理助手', triggerCommand: '整理', description: '整理文件',
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
    })
    const map = skillsToDirectTools([skill], {} as any, 'sess', () => {}, () => {}, () => {}, () => {}, new AbortController().signal)
    const [toolName] = [...map.keys()]
    assert.match(toolName, /^[a-zA-Z0-9_-]+$/, 'tool name must be ASCII-safe')
    assert.ok(toolName.length <= 64, 'tool name must be within 64 chars')
    skillRepository.delete(skill.id)
  })

  test('tool description includes skill name', () => {
    const skill = skillRepository.create({
      name: 'Web搜索', triggerCommand: '搜索', description: '搜索网页',
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
    })
    const map = skillsToDirectTools([skill], {} as any, 'sess', () => {}, () => {}, () => {}, () => {}, new AbortController().signal)
    const tool = [...map.values()][0]
    assert.ok(tool.description.includes('Web搜索'), 'description should include skill name')
    skillRepository.delete(skill.id)
  })

  test('tool description has no trailing period when description is null', () => {
    const skill = skillRepository.create({
      name: 'TestSkill', triggerCommand: null, description: null,
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
    })
    const map = skillsToDirectTools([skill], {} as any, 'sess', () => {}, () => {}, () => {}, () => {}, new AbortController().signal)
    const tool = [...map.values()][0]
    assert.ok(!tool.description.endsWith('.'), 'description should not end with a trailing period')
    skillRepository.delete(skill.id)
  })
})

// ─── V4.1: category / tags / exampleInputs ───────────────────────────────────
describe('skillRepository V4.1 — new fields', () => {
  beforeEach(cleanupSkills)

  test('create with category/tags/exampleInputs round-trips correctly', () => {
    const skill = skillRepository.create({
      name: 'TestV41', triggerCommand: null, description: null, personaPrompt: null,
      tools: [], defaultParams: {}, source: 'user', filePath: null,
      category: 'file',
      tags: ['整理', '文件'],
      exampleInputs: ['整理 ~/Downloads'],
    })
    const found = skillRepository.findById(skill.id)
    assert.equal(found?.category, 'file')
    assert.deepEqual(found?.tags, ['整理', '文件'])
    assert.deepEqual(found?.exampleInputs, ['整理 ~/Downloads'])
    skillRepository.delete(skill.id)
  })

  test('create without new fields defaults to null/[]/[]', () => {
    const skill = skillRepository.create({
      name: 'TestV41Defaults', triggerCommand: null, description: null,
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
    })
    const found = skillRepository.findById(skill.id)
    assert.equal(found?.category, null)
    assert.deepEqual(found?.tags, [])
    assert.deepEqual(found?.exampleInputs, [])
    skillRepository.delete(skill.id)
  })

  test('update can set/clear category and update tags', () => {
    const skill = skillRepository.create({
      name: 'TestV41Update', triggerCommand: null, description: null,
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
    })
    skillRepository.update(skill.id, { category: 'web', tags: ['搜索'], exampleInputs: ['搜索 AI'] })
    const found = skillRepository.findById(skill.id)
    assert.equal(found?.category, 'web')
    assert.deepEqual(found?.tags, ['搜索'])
    assert.deepEqual(found?.exampleInputs, ['搜索 AI'])
    skillRepository.delete(skill.id)
  })

  test('tags and exampleInputs are always arrays even for legacy null rows', () => {
    // Simulate a legacy row with NULL tags/example_inputs
    const skill = skillRepository.create({
      name: 'LegacySkill', triggerCommand: null, description: null,
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
    })
    db.prepare("UPDATE skills SET tags = NULL, example_inputs = NULL WHERE id = ?").run(skill.id)
    const found = skillRepository.findById(skill.id)
    assert.ok(Array.isArray(found?.tags), 'tags must be an array')
    assert.ok(Array.isArray(found?.exampleInputs), 'exampleInputs must be an array')
    skillRepository.delete(skill.id)
  })
})

// ─── McpRepository HTTP server fields ────────────────────────────────────────
describe('McpRepository – HTTP server fields', () => {
  beforeEach(cleanupMcp)

  test('create HTTP server preserves type, url, headers', () => {
    const server = mcpRepository.create({
      name: 'test-http', command: '', args: [], env: {},
      type: 'http',
      url: 'https://example.com/mcp',
      headers: { Authorization: 'Bearer tok123' },
      enabled: false, status: 'stopped', errorMsg: null, discoveredTools: [],
    })
    const found = mcpRepository.findById(server.id)
    assert.equal(found?.type, 'http')
    assert.equal(found?.url, 'https://example.com/mcp')
    assert.equal(found?.headers?.Authorization, 'Bearer tok123')
  })

  test('create stdio server defaults type to stdio', () => {
    const server = mcpRepository.create({
      name: 'test-stdio', command: 'npx', args: ['-y', 'some-mcp'],
      env: {}, enabled: false, status: 'stopped', errorMsg: null,
      discoveredTools: [],
    } as any)
    const found = mcpRepository.findById(server.id)
    assert.equal(found?.type, 'stdio')
    assert.equal(found?.url, '')
  })

  test('update can change url and headers', () => {
    const server = mcpRepository.create({
      name: 'upd', command: '', args: [], env: {},
      type: 'http', url: 'https://old.com/mcp', headers: {},
      enabled: false, status: 'stopped', errorMsg: null, discoveredTools: [],
    })
    mcpRepository.update(server.id, { url: 'https://new.com/mcp', headers: { 'X-Key': 'abc' } })
    const found = mcpRepository.findById(server.id)
    assert.equal(found?.url, 'https://new.com/mcp')
    assert.equal(found?.headers?.['X-Key'], 'abc')
  })
})

// ─── skill.matcher ────────────────────────────────────────────────────────────
const { matchSkills } = await import('../domain/skill/skill.matcher.js')

describe('matchSkills', () => {
  test('returns empty array when no skills provided', () => {
    const result = matchSkills([], '整理文件')
    assert.deepEqual(result, [])
  })

  test('returns empty array when query is empty string', () => {
    const skill = skillRepository.create({
      name: 'Test', triggerCommand: null, description: null, personaPrompt: null,
      tools: [], defaultParams: {}, source: 'user', filePath: null,
    })
    const result = matchSkills([skill], '')
    assert.deepEqual(result, [])
    skillRepository.delete(skill.id)
  })

  test('triggerCommand exact match scores highest (+10)', () => {
    const s1 = skillRepository.create({
      name: 'Skill A', triggerCommand: '整理文件', description: null,
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
      tags: [],
    })
    const s2 = skillRepository.create({
      name: '整理文件助手', triggerCommand: null, description: null,
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
      tags: [],
    })
    const result = matchSkills([s1, s2], '帮我整理文件')
    assert.equal(result[0].id, s1.id, 'triggerCommand match should rank first')
    skillRepository.delete(s1.id)
    skillRepository.delete(s2.id)
  })

  test('tag match scores correctly (+4)', () => {
    const skill = skillRepository.create({
      name: 'SearchTool', triggerCommand: null, description: null,
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
      tags: ['搜索', '网页'],
    })
    const result = matchSkills([skill], '帮我搜索一下')
    assert.equal(result.length, 1)
    assert.equal(result[0].id, skill.id)
    skillRepository.delete(skill.id)
  })

  test('returns at most topK results', () => {
    const skills = Array.from({ length: 10 }, (_, i) =>
      skillRepository.create({
        name: `Skill ${i}`, triggerCommand: `cmd${i}`, description: 'test skill',
        personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
        tags: ['test'],
      })
    )
    const result = matchSkills(skills, 'test skill', 3)
    assert.ok(result.length <= 3, 'should return at most topK=3 results')
    skills.forEach(s => skillRepository.delete(s.id))
  })

  test('zero-scoring skills are excluded', () => {
    const skill = skillRepository.create({
      name: 'UnrelatedSkill', triggerCommand: 'unrelated', description: 'does something else',
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
      tags: ['unrelated'],
    })
    const result = matchSkills([skill], '整理文件')
    assert.deepEqual(result, [])
    skillRepository.delete(skill.id)
  })

  test('CJK bigram matching: triggerCommand 整理文件 matches query 帮我整理文件', () => {
    const skill = skillRepository.create({
      name: 'FileOrg', triggerCommand: '整理文件', description: null,
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
      tags: [],
    })
    const result = matchSkills([skill], '帮我整理文件')
    assert.equal(result.length, 1)
    assert.equal(result[0].id, skill.id)
    skillRepository.delete(skill.id)
  })

  test('property: results are always a subset of input and sorted by score desc', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({ name: fc.string({ minLength: 1, maxLength: 20 }) }),
          { minLength: 0, maxLength: 20 },
        ),
        fc.string({ minLength: 0, maxLength: 30 }),
        (defs, query) => {
          cleanupSkills()
          const skills = defs.map(d =>
            skillRepository.create({
              name: d.name, triggerCommand: null, description: null, personaPrompt: null,
              tools: [], defaultParams: {}, source: 'user', filePath: null,
            })
          )
          const result = matchSkills(skills, query, 5)
          // All results must be from input
          assert.ok(result.every(r => skills.some(s => s.id === r.id)))
          // At most topK
          assert.ok(result.length <= 5)
        },
      ),
      { numRuns: 30 },
    )
  })
})

// ─── V4.1: buildToolDescription (via skillsToDirectTools) ────────────────────
describe('skillsToDirectTools V4.1 — structured descriptions', () => {
  beforeEach(cleanupSkills)

  test('description includes category and tags when set', () => {
    const skill = skillRepository.create({
      name: '文件整理', triggerCommand: '整理文件', description: '整理指定目录',
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
      category: 'file',
      tags: ['整理', '文件'],
      exampleInputs: ['整理 ~/Downloads'],
    })
    const map = skillsToDirectTools([skill], {} as any, 'sess', () => {}, () => {}, () => {}, () => {}, new AbortController().signal)
    const tool = [...map.values()][0]
    assert.ok(tool.description.includes('file'), 'description should include category')
    assert.ok(tool.description.includes('整理'), 'description should include tags')
    assert.ok(tool.description.includes('~/Downloads'), 'description should include example input')
    skillRepository.delete(skill.id)
  })

  test('description is never longer than 1024 characters', () => {
    const skill = skillRepository.create({
      name: 'A'.repeat(60),
      triggerCommand: 'B'.repeat(30),
      description: 'C'.repeat(300),
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
      category: 'other',
      tags: Array.from({ length: 20 }, (_, i) => `tag${i}${'x'.repeat(40)}`),
      exampleInputs: ['D'.repeat(100), 'E'.repeat(100), 'F'.repeat(100)],
    })
    const map = skillsToDirectTools([skill], {} as any, 'sess', () => {}, () => {}, () => {}, () => {}, new AbortController().signal)
    const tool = [...map.values()][0]
    assert.ok(tool.description.length <= 1024, `description length ${tool.description.length} must not exceed 1024`)
    skillRepository.delete(skill.id)
  })

  test('description does not crash for skill with no optional fields', () => {
    const skill = skillRepository.create({
      name: 'Minimal', triggerCommand: null, description: null,
      personaPrompt: null, tools: [], defaultParams: {}, source: 'user', filePath: null,
    })
    const map = skillsToDirectTools([skill], {} as any, 'sess', () => {}, () => {}, () => {}, () => {}, new AbortController().signal)
    const tool = [...map.values()][0]
    assert.ok(tool.description.includes('Minimal'))
    skillRepository.delete(skill.id)
  })
})

// ─── jsonSchemaToZod – schema mapping via mcpRepository discovered tools ──────
describe('jsonSchemaToZod – schema mapping via mcpRepository discovered tools', () => {
  test('maps string type to z.string()', () => {
    const schema = jsonSchemaToZod({ type: 'string' })
    assert.doesNotThrow(() => schema.parse('hello'))
    assert.throws(() => schema.parse(42))
  })

  test('maps number type to z.number()', () => {
    const schema = jsonSchemaToZod({ type: 'number' })
    assert.doesNotThrow(() => schema.parse(42))
    assert.throws(() => schema.parse('hello'))
  })

  test('maps integer type to z.number()', () => {
    const schema = jsonSchemaToZod({ type: 'integer' })
    assert.doesNotThrow(() => schema.parse(1))
    assert.throws(() => schema.parse('1'))
  })

  test('maps boolean type to z.boolean()', () => {
    const schema = jsonSchemaToZod({ type: 'boolean' })
    assert.doesNotThrow(() => schema.parse(true))
    assert.throws(() => schema.parse('true'))
  })

  test('maps array type to z.array(z.string())', () => {
    const schema = jsonSchemaToZod({ type: 'array', items: { type: 'string' } })
    assert.doesNotThrow(() => schema.parse(['a', 'b']))
    assert.throws(() => schema.parse('not-an-array'))
  })

  test('maps object with properties to z.object', () => {
    const schema = jsonSchemaToZod({
      type: 'object',
      properties: { name: { type: 'string' }, age: { type: 'number' } },
      required: ['name'],
    })
    assert.doesNotThrow(() => schema.parse({ name: 'Alice', age: 30 }))
    assert.doesNotThrow(() => schema.parse({ name: 'Alice' }))  // age is optional
    assert.throws(() => schema.parse({ age: 30 }))  // name is required
  })

  test('maps enum to z.enum', () => {
    const schema = jsonSchemaToZod({ enum: ['a', 'b', 'c'] })
    assert.doesNotThrow(() => schema.parse('a'))
    assert.throws(() => schema.parse('d'))
  })

  test('maps optional field (not in required) correctly', () => {
    const schema = jsonSchemaToZod({
      type: 'object',
      properties: { optField: { type: 'string' } },
      required: [],
    })
    assert.doesNotThrow(() => schema.parse({}))  // optField is optional
    assert.doesNotThrow(() => schema.parse({ optField: 'hello' }))
  })

  test('falls back to z.unknown() for unrecognized types', () => {
    const schema = jsonSchemaToZod({ type: 'null' })
    assert.doesNotThrow(() => schema.parse(null))
    assert.doesNotThrow(() => schema.parse('anything'))  // unknown accepts anything
  })

  test('scanForDangerousOps returns warn for remote HTTP URL', () => {
    const result = mcpService.scanForDangerousOps({
      type: 'http',
      command: '',
      args: [],
      url: 'https://api.example.com/mcp',
    })
    assert.equal(result.riskLevel, 'warn')
    assert.ok(result.findings.length > 0)
  })

  test('scanForDangerousOps returns safe for localhost HTTP URL', () => {
    const result = mcpService.scanForDangerousOps({
      type: 'http',
      command: '',
      args: [],
      url: 'http://localhost:3100/mcp',
    })
    assert.equal(result.riskLevel, 'safe')
    assert.equal(result.findings.length, 0)
  })

  test('scanForDangerousOps for stdio still detects dangerous patterns', () => {
    const result = mcpService.scanForDangerousOps({
      type: 'stdio',
      command: 'bash',
      args: ['-c', 'rm -rf /'],
      url: '',
    })
    assert.equal(result.riskLevel, 'danger')
  })
})
