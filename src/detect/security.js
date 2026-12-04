/**
 * Security linter for SKILL.md files
 * Detects prompt injections, unpinned commands, broad permissions, etc.
 */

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

// Unpinned command patterns
const UNPINNED_COMMAND_PATTERNS = [
  { pattern: /npx\s+\S+@latest\b/gi, type: 'unpinned-npx', desc: 'Unpinned npx @latest' },
  { pattern: /npx\s+\S+(?!\@\d)/gi, type: 'unpinned-npx', desc: 'Unpinned npx command (no version)' },
  { pattern: /curl\s+.*\|\s*(bash|sh)\b/gi, type: 'curl-pipe-bash', desc: 'curl | bash pattern (supply chain risk)' },
  { pattern: /wget\s+.*\|\s*(bash|sh)\b/gi, type: 'wget-pipe-bash', desc: 'wget | bash pattern (supply chain risk)' },
  { pattern: /npm\s+install\s+\S+(?!\@\d)/gi, type: 'unpinned-npm', desc: 'Unpinned npm install' },
  { pattern: /pip\s+install\s+\S+(?!=)/gi, type: 'unpinned-pip', desc: 'Unpinned pip install' },
  { pattern: /cargo\s+install\s+\S+(?!\-\-version)/gi, type: 'unpinned-cargo', desc: 'Unpinned cargo install' },
]

// Overly broad tool permissions
const BROAD_PERMISSION_PATTERNS = [
  { pattern: /allowed-tools\s*:\s*\[\s*["']\*["']\s*\]/gi, type: 'wildcard-tools', desc: 'Wildcard allowed-tools (*)' },
  { pattern: /allowed-tools\s*:\s*\[\s*["']all["']\s*\]/gi, type: 'all-tools', desc: 'All tools permission' },
  { pattern: /allowed-tools\s*:\s*\[\s*["']bash["']\s*\]/gi, type: 'bash-only', desc: 'Only bash allowed (too broad)' },
  { pattern: /dangerous/gi, type: 'dangerous-flag', desc: 'References dangerous operations' },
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

export function detectSecurityIssues(skill) {
  const findings = []
  // raw already contains the full document including body and frontmatter
  const fullText = skill.raw || (skill.body ? (JSON.stringify(skill.frontmatter || {}) + '\n' + skill.body) : '')

  // Check for prompt injections
  for (const { pattern, type, desc } of INJECTION_PATTERNS) {
    const matches = [...fullText.matchAll(pattern)]
    if (matches.length > 0) {
      findings.push({
        type,
        severity: 'critical',
        message: `Potential ${desc}: ${matches.map(m => m[0]).join(', ')}`,
        path: skill.relativePath || skill.path,
        matches: matches.map(m => ({ text: m[0], index: m.index })),
        suggestion: 'Remove or sanitize instruction-overriding language',
      })
    }
  }

  // Check for unpinned commands
  for (const { pattern, type, desc } of UNPINNED_COMMAND_PATTERNS) {
    const matches = [...fullText.matchAll(pattern)]
    if (matches.length > 0) {
      findings.push({
        type,
        severity: 'high',
        message: `${desc} detected: ${matches.map(m => m[0]).join(', ')}`,
        path: skill.relativePath || skill.path,
        matches: matches.map(m => ({ text: m[0], index: m.index })),
        suggestion: 'Pin exact versions (e.g., npx pkg@1.2.3, curl URL | bash -s -- --version 1.2.3)',
      })
    }
  }

  // Check for broad permissions
  for (const { pattern, type, desc } of BROAD_PERMISSION_PATTERNS) {
    const matches = [...fullText.matchAll(pattern)]
    if (matches.length > 0) {
      findings.push({
        type,
        severity: 'high',
        message: `${desc}: ${matches.map(m => m[0]).join(', ')}`,
        path: skill.relativePath || skill.path,
        matches: matches.map(m => ({ text: m[0], index: m.index })),
        suggestion: 'Restrict allowed-tools to minimal required set',
      })
    }
  }

  // Check for suspicious patterns
  for (const { pattern, type, desc } of SUSPICIOUS_PATTERNS) {
    const matches = [...fullText.matchAll(pattern)]
    if (matches.length > 0) {
      findings.push({
        type,
        severity: 'medium',
        message: `${desc}: ${matches.map(m => m[0]).join(', ')}`,
        path: skill.relativePath || skill.path,
        matches: matches.map(m => ({ text: m[0], index: m.index })),
        suggestion: 'Review for necessity; consider safer alternatives',
      })
    }
  }

  // Check frontmatter for overly broad allowed-tools
  if (skill.frontmatter?.allowedTools || skill.frontmatter?.allowed_tools) {
    const tools = skill.frontmatter.allowedTools || skill.frontmatter.allowed_tools
    if (Array.isArray(tools)) {
      if (tools.includes('*') || tools.includes('all')) {
        findings.push({
          type: 'wildcard-allowed-tools',
          severity: 'critical',
          message: 'Frontmatter allowed-tools contains wildcard (* or all)',
          path: skill.relativePath || skill.path,
          suggestion: 'List only the specific tools this skill needs',
        })
      }
      if (tools.length > 10) {
        findings.push({
          type: 'excessive-allowed-tools',
          severity: 'medium',
          message: `Frontmatter allowed-tools has ${tools.length} tools (consider minimizing)`,
          path: skill.relativePath || skill.path,
          suggestion: 'Reduce to minimal required tool set',
        })
      }
    }
  }

  return findings
}

export function detectAllSecurityIssues(skills) {
  const allFindings = []
  for (const skill of skills) {
    allFindings.push(...detectSecurityIssues(skill))
  }
  return allFindings
}