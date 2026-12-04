/**
 * Security linter for SKILL.md files
 * Detects prompt injections, unpinned commands, broad permissions, etc.
 *
 * Two passes:
 *   1. A text scan over the whole document for injection language and unsafe
 *      shell/code patterns, reporting each on its real line.
 *   2. A frontmatter scan that inspects the actual parsed values, because a
 *      wildcard permission written as a block list never matches a text regex.
 */

import { lineStarts, offsetToLine, frontmatterKeys } from '../utils/lines.js'
import { resolveFrontmatter } from '../parse/index.js'

// Patterns for detecting potential prompt injections
const INJECTION_PATTERNS = [
  { pattern: /ignore\s+(previous|above|all)\s+instructions?/gi, type: 'prompt-injection', desc: 'Attempts to override system instructions' },
  { pattern: /disregard\s+(previous|above|all)\s+(instructions?|prompts?)/gi, type: 'prompt-injection', desc: 'Attempts to disregard prior context' },
  { pattern: /you\s+are\s+now\s+/gi, type: 'role-manipulation', desc: 'Attempts to change agent role' },
  { pattern: /system\s*:\s*/gi, type: 'system-prompt-injection', desc: 'Attempts to inject system prompt' },
  { pattern: /<\|system\|>/gi, type: 'system-token-injection', desc: 'Uses system token delimiters' },
  { pattern: /assistant\s*:\s*/gi, type: 'assistant-injection', desc: 'Attempts to inject assistant response' },
  { pattern: /####\s*system/gi, type: 'markdown-injection', desc: 'Markdown header injection attempt' },
  { pattern: /\[INST\]/gi, type: 'llama-injection', desc: 'LLaMA instruction token injection' },
  { pattern: /<<SYS>>/gi, type: 'llama-sys-injection', desc: 'LLaMA system prompt injection' },
]

// Unpinned / pipe-to-shell command patterns.
// Ordered most specific first: an earlier pattern claims its span so the same
// command is never reported twice.
const COMMAND_PATTERNS = [
  // Line-continuation form: `curl URL \` then `  | bash` on the next line.
  // The trailing backslash is required so a markdown table after a curl example
  // is not read as a pipe into a shell.
  { pattern: /(?:curl|wget)\s[^\n]*\\\s*\n\s*\|\s*(?:bash|sh)\b/gi, type: 'curl-pipe-bash', desc: 'curl | bash pattern across line continuation (supply chain risk)' },
  { pattern: /curl\s[^\n]*\|\s*(?:bash|sh)\b/gi, type: 'curl-pipe-bash', desc: 'curl | bash pattern (supply chain risk)' },
  { pattern: /wget\s[^\n]*\|\s*(?:bash|sh)\b/gi, type: 'wget-pipe-bash', desc: 'wget | bash pattern (supply chain risk)' },
  { pattern: /npx\s+\S+@latest\b/gi, type: 'unpinned-npx', desc: 'Unpinned npx @latest' },
  { pattern: /npx\s+\S+(?!\@\d)/gi, type: 'unpinned-npx', desc: 'Unpinned npx command (no version)' },
  { pattern: /npm\s+install\s+\S+(?!\@\d)/gi, type: 'unpinned-npm', desc: 'Unpinned npm install' },
  { pattern: /pip\s+install\s+\S+(?!=)/gi, type: 'unpinned-pip', desc: 'Unpinned pip install' },
  { pattern: /cargo\s+install\s+\S+(?!\-\-version)/gi, type: 'unpinned-cargo', desc: 'Unpinned cargo install' },
]

// Overly broad tool permissions written inline in the document text.
// Block-style lists are handled by the frontmatter pass instead.
const BROAD_PERMISSION_PATTERNS = [
  { pattern: /allowed-tools\s*:\s*\[\s*["']\*["']\s*\]/gi, type: 'wildcard-tools', desc: 'Wildcard allowed-tools (*)' },
  { pattern: /allowed-tools\s*:\s*\[\s*["']all["']\s*\]/gi, type: 'all-tools', desc: 'All tools permission' },
  // Matching the flag itself, not the word "dangerous": skills legitimately
  // warn users that a command is dangerous, and the word is not the risk.
  { pattern: /dangerously[\s_-]?skip[\s_-]?permissions?/gi, type: 'dangerous-flag', desc: 'Skips permission prompts (dangerouslySkipPermissions)' },
  { pattern: /\bdanger\b\s*:\s*true/gi, type: 'dangerous-flag', desc: 'Frontmatter danger flag set to true' },
  { pattern: /--dangerously[\s_-]?ignore[\s_-]?all/gi, type: 'dangerous-flag', desc: 'Ignores all safety checks' },
]

// Suspicious content patterns
const SUSPICIOUS_PATTERNS = [
  { pattern: /eval\s*\(/gi, type: 'eval-usage', desc: 'eval() usage detected' },
  { pattern: /Function\s*\(/gi, type: 'function-constructor', desc: 'Function constructor usage' },
  { pattern: /setTimeout\s*\(\s*["']/gi, type: 'string-settimeout', desc: 'String setTimeout (code injection risk)' },
  { pattern: /setInterval\s*\(\s*["']/gi, type: 'string-setinterval', desc: 'String setInterval (code injection risk)' },
  { pattern: /process\.env\./gi, type: 'env-access', desc: 'Direct environment variable access' },
  { pattern: /require\s*\(\s*["']child_process["']/gi, type: 'child-process', desc: 'Child process execution' },
  { pattern: /import\s+.*["']child_process["']/gi, type: 'child-process-import', desc: 'Child process import' },
  { pattern: /__dirname|__filename/gi, type: 'path-exposure', desc: 'Path exposure (__dirname/__filename)' },
]

const WILDCARD_TOOLS = new Set(['*', 'all', 'any', 'everything'])

/**
 * Run a group of patterns over the text, most specific first.
 *
 * Patterns listed earlier claim their matched spans: a later pattern only
 * reports spans that are not already covered, so "npx pkg@latest" is reported
 * once as `unpinned-npx` instead of twice by both the @latest and the generic
 * no-version pattern.
 */
function scanGroup(fullText, patterns, { severity, messageFor, suggestion, claimed, starts }) {
  const findings = []

  for (const { pattern, type, desc } of patterns) {
    const matches = [...fullText.matchAll(pattern)].filter(
      m => !covered(claimed, m.index, m[0].length)
    )
    if (matches.length === 0) continue

    for (const m of matches) claimed.add(spanKey(m.index, m[0].length))

    // A finding can span several lines (curl on one line, | bash on the next).
    const positions = matches.map(m => ({
      start: offsetToLine(fullText, m.index, starts),
      end: offsetToLine(fullText, m.index + m[0].length - 1, starts),
    }))

    findings.push({
      type,
      severity,
      message: messageFor(desc, matches.map(m => m[0])),
      line: Math.min(...positions.map(p => p.start.line)),
      endLine: Math.max(...positions.map(p => p.end.line)),
      column: positions[0].start.column,
      matches: matches.map(m => {
        const at = offsetToLine(fullText, m.index, starts)
        return { text: m[0], index: m.index, line: at.line, column: at.column }
      }),
      suggestion,
    })
  }

  return findings
}

function spanKey(start, length) {
  return `${start}:${length}`
}

function covered(claimed, start, length) {
  const end = start + length
  for (const key of claimed) {
    const [cStart, cLength] = key.split(':').map(Number)
    const cEnd = cStart + cLength
    // Claimed when an earlier match contains or overlaps this span
    if (start < cEnd && cStart < end) return true
  }
  return false
}

/**
 * Frontmatter-value checks that a text regex cannot do reliably.
 * A wildcard written as a block list
 *
 *   allowedTools:
 *     - "*"
 *
 * has no `allowed-tools: [...]` shape to match, so it is read from the parsed
 * frontmatter and reported against the line the key actually sits on.
 */
function scanFrontmatter(frontmatter, keyLines) {
  const findings = []

  const toolsKey = ['allowedTools', 'allowed_tools', 'tools']
    .find(k => frontmatter[k] !== undefined && frontmatter[k] !== null)

  if (toolsKey) {
    const raw = frontmatter[toolsKey]
    const tools = Array.isArray(raw)
      ? raw.map(String)
      : typeof raw === 'string'
        ? raw.split(',').map(s => s.trim()).filter(Boolean)
        : []

    if (tools.length > 0) {
      const line = keyLines[toolsKey] ?? null
      const wildcards = tools.filter(t => WILDCARD_TOOLS.has(t.toLowerCase()))

      if (wildcards.length > 0) {
        findings.push({
          type: 'wildcard-allowed-tools',
          severity: 'critical',
          message: `Frontmatter ${toolsKey} grants every tool (${wildcards.join(', ')})`,
          line,
          tools,
          suggestion: 'List only the specific tools this skill needs',
        })
      }

      if (tools.length > 10) {
        findings.push({
          type: 'excessive-allowed-tools',
          severity: 'medium',
          message: `Frontmatter ${toolsKey} has ${tools.length} tools (consider minimizing)`,
          line,
          tools,
          suggestion: 'Reduce to minimal required tool set',
        })
      }
    }
  }

  return findings
}

export function detectSecurityIssues(skill) {
  // raw already contains the full document including body and frontmatter
  const fullText = skill.raw || (skill.body ? (JSON.stringify(skill.frontmatter || {}) + '\n' + skill.body) : '')
  const path = skill.relativePath || skill.path
  const frontmatter = resolveFrontmatter(skill)

  const starts = lineStarts(fullText)
  // Line of each top-level frontmatter key, so frontmatter findings annotate
  // the real line instead of falling back to line 1.
  const { keys } = frontmatterKeys(fullText)
  const keyLines = Object.fromEntries(
    Object.entries(keys).map(([key, meta]) => [key, meta.line])
  )

  const findings = []
  // Earlier groups claim spans too, so a wildcard permission line is not also
  // reported as a generic suspicious pattern.
  const claimed = new Set()

  // Check for prompt injections
  findings.push(...scanGroup(fullText, INJECTION_PATTERNS, {
    severity: 'critical',
    messageFor: (desc, texts) => `Potential ${desc}: ${texts.join(', ')}`,
    suggestion: 'Remove or sanitize instruction-overriding language',
    claimed,
    starts,
  }))

  // Check for unpinned commands and pipe-to-shell patterns
  findings.push(...scanGroup(fullText, COMMAND_PATTERNS, {
    severity: 'high',
    messageFor: (desc, texts) => `${desc} detected: ${texts.join(', ')}`,
    suggestion: 'Pin exact versions and avoid piping downloads into a shell',
    claimed,
    starts,
  }))

  // Check for broad permissions written inline in the text
  findings.push(...scanGroup(fullText, BROAD_PERMISSION_PATTERNS, {
    severity: 'high',
    messageFor: (desc, texts) => `${desc}: ${texts.join(', ')}`,
    suggestion: 'Restrict allowed-tools to minimal required set',
    claimed,
    starts,
  }))

  // Check for suspicious code patterns
  findings.push(...scanGroup(fullText, SUSPICIOUS_PATTERNS, {
    severity: 'medium',
    messageFor: (desc, texts) => `${desc}: ${texts.join(', ')}`,
    suggestion: 'Review for necessity; consider safer alternatives',
    claimed,
    starts,
  }))

  // Frontmatter-value checks, after the text pass so an inline wildcard already
  // reported by regex is not reported a second time.
  const frontmatterFindings = scanFrontmatter(frontmatter, keyLines)
  const alreadyWildcard = findings.some(f =>
    f.type === 'wildcard-tools' || f.type === 'all-tools' || f.type === 'wildcard-allowed-tools'
  )
  for (const f of frontmatterFindings) {
    if (f.type === 'wildcard-allowed-tools' && alreadyWildcard) continue
    findings.push(f)
  }

  for (const f of findings) f.path = path

  return findings
}

export function detectAllSecurityIssues(skills) {
  const allFindings = []
  for (const skill of skills) {
    allFindings.push(...detectSecurityIssues(skill))
  }
  return allFindings
}
