/**
 * SARIF 2.1.0 output formatter for GitHub PR annotations
 *
 * GitHub Code Scanning maps SARIF levels onto PR annotations and needs:
 *   - `artifactLocation.uri` as a slash-separated relative path
 *   - `region.startLine` (1-based) to pin the annotation to a line
 * A finding with no line resolves to line 1, which is still better than
 * dropping the location entirely.
 */

import { lineText } from '../utils/lines.js'

// Human-readable rule metadata. Anything not listed falls back to the rule id.
const RULE_DESCRIPTIONS = {
  'prompt-injection': 'Instruction-overriding language in a skill file',
  'role-manipulation': 'Language attempting to change the agent role',
  'system-prompt-injection': 'System prompt delimiter in skill content',
  'system-token-injection': 'Model chat token delimiter in skill content',
  'assistant-injection': 'Assistant turn delimiter in skill content',
  'markdown-injection': 'Markdown header used to fake a system section',
  'llama-injection': 'LLaMA instruction token in skill content',
  'llama-sys-injection': 'LLaMA system prompt token in skill content',
  'unpinned-npx': 'npx invoked without an exact version',
  'curl-pipe-bash': 'curl piped into a shell (supply chain risk)',
  'wget-pipe-bash': 'wget piped into a shell (supply chain risk)',
  'unpinned-npm': 'npm install without an exact version',
  'unpinned-pip': 'pip install without an exact version',
  'unpinned-cargo': 'cargo install without an exact version',
  'wildcard-tools': 'allowed-tools set to a wildcard',
  'all-tools': 'allowed-tools grants every tool',
  'wildcard-allowed-tools': 'Frontmatter allowed-tools grants every tool',
  'excessive-allowed-tools': 'allowed-tools grants more tools than the skill likely needs',
  'dangerous-flag': 'Skill references dangerous operations',
  'eval-usage': 'eval() usage',
  'function-constructor': 'Function constructor usage',
  'string-settimeout': 'setTimeout called with a string (code injection risk)',
  'string-setinterval': 'setInterval called with a string (code injection risk)',
  'env-access': 'Direct environment variable access',
  'child-process': 'Child process execution',
  'child-process-import': 'Child process import',
  'path-exposure': 'Path exposure via __dirname/__filename',
  'routing-collision': 'Two skills claim overlapping trigger phrases',
  'token-budget-global': 'Total skill tokens exceed the configured budget',
  'token-budget-skill': 'A single skill exceeds the per-skill token budget',
  'compat-missing-required': 'Frontmatter missing a field a target agent requires',
  'compat-deprecated-field': 'Frontmatter uses a field a target agent deprecates',
  'compat-unknown-field': 'Frontmatter uses a field a target agent does not recognise',
  'compat-wrong-directory': 'Skill lives in a directory a target agent does not read',
}

export function toSARIF(findings, options = {}) {
  const {
    toolName = 'skillclash',
    version = '0.1.0',
    textByPath = new Map(),
  } = options

  let locationSeq = 0

  const results = findings.map(f => {
    const result = {
      ruleId: f.type,
      level: severityToLevel(f.severity),
      message: { text: f.message },
      properties: {
        ...f,
        // The raw match array can be large and duplicates what region + message
        // already convey; keep only the count.
        matches: undefined,
        matchCount: f.matches ? f.matches.length : undefined,
        tags: ['skillclash', f.type],
      },
    }

    const locations = locationsFor(f, textByPath, () => `loc-${++locationSeq}`)
    // A SARIF result may omit locations, but it may not point at a file that
    // does not exist: GitHub rejects the upload when an artifact URI cannot be
    // resolved against the commit.
    if (locations.length > 0) {
      result.locations = locations
      // A two-file finding (a collision) anchors on the first file and marks
      // the others as related, so both show up in the annotation.
      if (locations.length > 1) {
        result.relationships = locations.slice(1).map(loc => ({
          target: { id: loc.id },
          relation: 'related',
        }))
      }
    }

    return result
  })

  return {
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [{
      tool: {
        driver: {
          name: toolName,
          version,
          informationUri: 'https://github.com/iamtatenda/skillclash',
          rules: buildRules(findings),
        },
      },
      results,
      columnKind: 'utf16',
    }],
  }
}

function buildRules(findings) {
  const byType = new Map()

  for (const f of findings) {
    if (!f.type) continue
    if (!byType.has(f.type)) {
      byType.set(f.type, { severity: f.severity, help: f.suggestion })
    } else if (severityRank(f.severity) > severityRank(byType.get(f.type).severity)) {
      byType.set(f.type, { severity: f.severity, help: f.suggestion })
    }
  }

  return [...byType.entries()].map(([type, { severity, help }]) => ({
    id: type,
    name: type,
    shortDescription: { text: RULE_DESCRIPTIONS[type] || type },
    fullDescription: { text: RULE_DESCRIPTIONS[type] || type },
    help: help ? { text: help } : undefined,
    defaultConfiguration: { level: severityToLevel(severity) },
  }))
}

function regionFor(f) {
  const startLine = Number.isInteger(f.line) && f.line > 0 ? f.line : 1
  const region = { startLine }

  if (Number.isInteger(f.endLine) && f.endLine > startLine) region.endLine = f.endLine
  if (Number.isInteger(f.column) && f.column > 1) region.startColumn = f.column

  return region
}

/**
 * One location per file a finding touches.
 *
 * `paths` covers findings that span two files (a routing collision); `path`
 * covers the ordinary single-file case. A finding with no file at all gets no
 * location rather than an invented one.
 */
function locationsFor(f, textByPath, nextId) {
  const paths = f.paths && f.paths.length > 0
    ? f.paths
    : (f.path ? [f.path] : [])

  return paths.map(p => {
    const uri = toUri(p)
    if (!uri) return null

    const region = regionFor(f)
    const source = textByPath.get(normalizeKey(p))
    // Include the offending source line when we still have the file text, so
    // the annotation shows real content rather than just a line number.
    if (source && f.line && !region.snippet) {
      const text = lineText(source, lineOffset(source, f.line))
      if (text) region.snippet = { text }
    }

    return { id: nextId(), physicalLocation: { artifactLocation: { uri }, region } }
  }).filter(Boolean)
}

function severityRank(severity) {
  return { critical: 4, high: 3, medium: 2, low: 1, info: 0 }[severity] ?? 0
}

function severityToLevel(severity) {
  switch (severity) {
    case 'critical': return 'error'
    case 'high': return 'error'
    case 'medium': return 'warning'
    case 'low': return 'note'
    default: return 'warning'
  }
}

/**
 * SARIF artifact URIs must be slash-separated and repo-relative.
 */
function toUri(path) {
  if (!path) return ''
  return path.replace(/\\/g, '/').replace(/^\.\//, '')
}

function normalizeKey(path) {
  return toUri(path)
}

function lineOffset(text, line) {
  let offset = 0
  for (let i = 1; i < line; i++) {
    const next = text.indexOf('\n', offset)
    if (next === -1) return offset
    offset = next + 1
  }
  return offset
}
