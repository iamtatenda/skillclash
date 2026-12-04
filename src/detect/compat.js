/**
 * Cross-agent compatibility matrix checker
 * Validates SKILL.md against known agent quirks
 */

import { frontmatterKeys } from '../utils/lines.js'
import { resolveFrontmatter } from '../parse/index.js'

// Known frontmatter keys per agent
const AGENT_SCHEMAS = {
  'claude-code': {
    required: ['description'],
    optional: ['name', 'whenToUse', 'allowedTools', 'model', 'effort', 'tools'],
    deprecated: [],
    quirks: [
      'whenToUse accepts array or string',
      'allowedTools maps to agent tool permissions',
      'description used for routing',
    ],
  },
  'codex': {
    required: ['description'],
    optional: ['name', 'when_to_use', 'allowed_tools', 'model'],
    deprecated: ['whenToUse'],
    quirks: [
      'Uses snake_case for when_to_use and allowed_tools',
      'No effort field support',
    ],
  },
  'gemini-cli': {
    required: ['description'],
    optional: ['name', 'whenToUse', 'tools'],
    deprecated: [],
    quirks: [
      'Limited frontmatter support',
      'Tools field maps to function declarations',
    ],
  },
  'cursor': {
    required: ['description'],
    optional: ['name', 'whenToUse', 'allowedTools', 'model'],
    deprecated: [],
    quirks: [
      'Similar to Claude Code but stricter validation',
      'Model field must match known models',
    ],
  },
  'opencode': {
    required: ['description'],
    optional: ['name', 'whenToUse', 'tools'],
    deprecated: [],
    quirks: [
      'Uses tools array for function calling',
      'No allowedTools concept',
    ],
  },
}

// Directory structure expectations per agent
const AGENT_DIRS = {
  'claude-code': ['.claude/skills', '.claude/agents'],
  'codex': ['.codex/skills', '.agents'],
  'gemini-cli': ['.gemini/skills'],
  'cursor': ['.cursor/skills', '.cursor/rules'],
  'opencode': ['.opencode/skill', 'skills'],
}

export function checkCompatibility(skills, options = {}) {
  const { targetAgents = Object.keys(AGENT_SCHEMAS) } = options
  const findings = []

  for (const skill of skills) {
    const path = skill.relativePath || skill.path
    const frontmatter = resolveFrontmatter(skill)
    // Frontmatter key -> line number, so each finding annotates the line that
    // actually needs the edit.
    const { keys } = frontmatterKeys(skill.raw || '')
    const lineOf = key => keys[key]?.line ?? null

    for (const agent of targetAgents) {
      const schema = AGENT_SCHEMAS[agent]
      if (!schema) continue

      // Check required fields
      for (const req of schema.required) {
        if (!frontmatter[req]) {
          findings.push({
            type: 'compat-missing-required',
            severity: 'high',
            agent,
            message: `Missing required field "${req}" for ${agent}`,
            path,
            // A missing field has no line of its own; the first frontmatter key
            // does, and that is where the addition belongs.
            line: lineOf(Object.keys(frontmatter)[0]) ?? 1,
            field: req,
            suggestion: `Add "${req}" to frontmatter`,
          })
        }
      }

      // Check for deprecated fields
      for (const dep of schema.deprecated) {
        if (frontmatter[dep]) {
          findings.push({
            type: 'compat-deprecated-field',
            severity: 'medium',
            agent,
            message: `Deprecated field "${dep}" used (${agent} uses ${getAlternative(dep, agent)})`,
            path,
            line: lineOf(dep),
            field: dep,
            suggestion: `Replace "${dep}" with "${getAlternative(dep, agent)}"`,
          })
        }
      }
    }

    findings.push(...unknownFieldFindings(frontmatter, targetAgents, path, lineOf))
    findings.push(...directoryFinding(skill, targetAgents, path))
  }

  return findings
}

/**
 * One finding per unrecognized field, naming every agent that ignores it.
 *
 * Reported per agent instead, a single `allowedTools` line becomes three
 * findings when the default five agents are targeted — three ways to say "make
 * one edit", and the report buries the findings that need different edits.
 */
function unknownFieldFindings(frontmatter, targetAgents, path, lineOf) {
  const unknownTo = new Map()

  for (const agent of targetAgents) {
    const schema = AGENT_SCHEMAS[agent]
    if (!schema) continue
    const knownFields = [...schema.required, ...schema.optional]

    for (const key of Object.keys(frontmatter)) {
      // A deprecated field already gets its own, more actionable finding, so it
      // is not reported a second time as merely unknown. `_`-prefixed keys are
      // the convention for fields no agent is expected to read.
      if (knownFields.includes(key) || schema.deprecated.includes(key) || key.startsWith('_')) continue
      if (!unknownTo.has(key)) unknownTo.set(key, [])
      unknownTo.get(key).push(agent)
    }
  }

  return [...unknownTo.entries()].map(([key, agents]) => ({
    type: 'compat-unknown-field',
    severity: 'low',
    agents,
    // `agent` stays populated for single-target runs, which is the shape the
    // matrix and older callers read.
    agent: agents[0],
    message: `Unknown field "${key}" for ${agents.join(', ')} (may be ignored)`,
    path,
    line: lineOf(key),
    field: key,
    suggestion: 'Consider removing, or prefix with _ for fields no agent should read',
  }))
}

/**
 * Flag a skill no target agent can load.
 *
 * Only when *none* of the targeted agents read that directory. A skill in
 * `.claude/skills` is reachable for Claude Code even though Gemini CLI would
 * look elsewhere, and emitting one finding per mismatched agent produced five
 * findings per file for a user who cannot fix them — the same file cannot live
 * in every agent's directory at once. Per-agent reachability is what the
 * `matrix` command is for.
 */
function directoryFinding(skill, targetAgents, path) {
  const skillDir = normalizeDir(skill.dir || '')
  const readers = []
  const expected = []

  for (const agent of targetAgents) {
    const dirs = AGENT_DIRS[agent] || []
    if (dirs.length === 0) continue
    if (dirs.some(d => skillDir.startsWith(normalizeDir(d)))) readers.push(agent)
    else expected.push(`${agent}: ${dirs.join(', ')}`)
  }

  if (readers.length > 0 || expected.length === 0) return []

  return [{
    type: 'compat-wrong-directory',
    severity: 'low',
    agents: targetAgents.filter(a => AGENT_SCHEMAS[a]),
    agent: targetAgents[0],
    message: `Skill in "${skillDir}" which none of the target agents read`,
    path,
    line: 1,
    currentDir: skillDir,
    expectedDirs: expected,
    suggestion: `Move it under one of: ${[...new Set(expected.flatMap(e => e.split(': ')[1].split(', ')))].join(', ')}`,
  }]
}

function normalizeDir(dir) {
  return dir.replace(/\\/g, '/').replace(/^\.\//, '')
}

function getAlternative(deprecated, agent) {
  const alternatives = {
    'whenToUse': { 'codex': 'when_to_use' },
    'allowedTools': { 'codex': 'allowed_tools' },
  }
  return alternatives[deprecated]?.[agent] || 'unknown'
}

/**
 * Generate compatibility matrix report
 */
export function generateCompatMatrix(skills, options = {}) {
  const { targetAgents = Object.keys(AGENT_SCHEMAS) } = options
  const matrix = {}

  for (const agent of targetAgents) {
    matrix[agent] = {
      passed: 0,
      failed: 0,
      warnings: 0,
      skills: {},
    }
  }

  for (const skill of skills) {
    const frontmatter = resolveFrontmatter(skill)
    for (const agent of targetAgents) {
      const schema = AGENT_SCHEMAS[agent]
      if (!schema) continue

      let status = 'pass'
      const issues = []

      for (const req of schema.required) {
        if (!frontmatter[req]) {
          status = 'fail'
          issues.push(`Missing required: ${req}`)
        }
      }

      for (const dep of schema.deprecated) {
        if (frontmatter[dep]) {
          status = status === 'pass' ? 'warn' : status
          issues.push(`Deprecated: ${dep}`)
        }
      }

      const key = skill.relativePath || skill.path
      matrix[agent].skills[key] = { status, issues }

      if (status === 'pass') matrix[agent].passed++
      else if (status === 'fail') matrix[agent].failed++
      else matrix[agent].warnings++
    }
  }

  return matrix
}