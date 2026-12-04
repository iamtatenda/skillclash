/**
 * Cross-agent compatibility matrix checker
 * Validates SKILL.md against known agent quirks
 */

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
    for (const agent of targetAgents) {
      const schema = AGENT_SCHEMAS[agent]
      if (!schema) continue

      // Check required fields
      for (const req of schema.required) {
        if (!skill.frontmatter[req]) {
          findings.push({
            type: 'compat-missing-required',
            severity: 'high',
            agent,
            message: `Missing required field "${req}" for ${agent}`,
            path: skill.relativePath || skill.path,
            field: req,
            suggestion: `Add "${req}" to frontmatter`,
          })
        }
      }

      // Check for deprecated fields
      for (const dep of schema.deprecated) {
        if (skill.frontmatter[dep]) {
          findings.push({
            type: 'compat-deprecated-field',
            severity: 'medium',
            agent,
            message: `Deprecated field "${dep}" used (${agent} uses ${getAlternative(dep, agent)})`,
            path: skill.relativePath || skill.path,
            field: dep,
            suggestion: `Replace "${dep}" with "${getAlternative(dep, agent)}"`,
          })
        }
      }

      // Check for unknown fields (warn)
      const knownFields = [...schema.required, ...schema.optional]
      for (const key of Object.keys(skill.frontmatter)) {
        if (!knownFields.includes(key) && !key.startsWith('_')) {
          findings.push({
            type: 'compat-unknown-field',
            severity: 'low',
            agent,
            message: `Unknown field "${key}" for ${agent} (may be ignored)`,
            path: skill.relativePath || skill.path,
            field: key,
            suggestion: `Consider removing or prefixing with _ for custom fields`,
          })
        }
      }
    }

    // Check directory structure
    for (const agent of targetAgents) {
      const expectedDirs = AGENT_DIRS[agent] || []
      const skillDir = skill.dir || ''
      const inExpectedDir = expectedDirs.some(d => skillDir.startsWith(d))
      if (!inExpectedDir && expectedDirs.length > 0) {
        findings.push({
          type: 'compat-wrong-directory',
          severity: 'low',
          agent,
          message: `Skill in "${skillDir}" but ${agent} expects skills in: ${expectedDirs.join(', ')}`,
          path: skill.relativePath || skill.path,
          currentDir: skillDir,
          expectedDirs,
          suggestion: `Move to one of: ${expectedDirs.join(', ')}`,
        })
      }
    }
  }

  return findings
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
    for (const agent of targetAgents) {
      const schema = AGENT_SCHEMAS[agent]
      if (!schema) continue

      let status = 'pass'
      const issues = []

      for (const req of schema.required) {
        if (!skill.frontmatter[req]) {
          status = 'fail'
          issues.push(`Missing required: ${req}`)
        }
      }

      for (const dep of schema.deprecated) {
        if (skill.frontmatter[dep]) {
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