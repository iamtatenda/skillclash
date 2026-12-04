/**
 * Human-readable output formatter with colors
 */

const COLORS = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  gray: '\x1b[90m',
}

const SEVERITY_COLOR = {
  critical: COLORS.red + COLORS.bold,
  high: COLORS.red,
  medium: COLORS.yellow,
  low: COLORS.blue,
  info: COLORS.cyan,
}

const SEVERITY_ICON = {
  critical: '🔴',
  high: '🟠',
  medium: '🟡',
  low: '🔵',
  info: 'ℹ️',
}

export function toHuman(findings, options = {}) {
  const { color = true, verbose = false, showSummary = true } = options
  const c = color ? COLORS : Object.fromEntries(Object.keys(COLORS).map(k => [k, '']))
  const sc = color ? SEVERITY_COLOR : Object.fromEntries(Object.keys(SEVERITY_COLOR).map(k => [k, '']))
  const si = SEVERITY_ICON

  if (findings.length === 0) {
    return `${c.green}✓ No issues found${c.reset}`
  }

  let output = ''

  // Group by severity for display
  const bySeverity = {
    critical: findings.filter(f => f.severity === 'critical'),
    high: findings.filter(f => f.severity === 'high'),
    medium: findings.filter(f => f.severity === 'medium'),
    low: findings.filter(f => f.severity === 'low'),
  }

  for (const severity of ['critical', 'high', 'medium', 'low']) {
    const items = bySeverity[severity]
    if (items.length === 0) continue

    output += `\n${sc[severity]}${si[severity]} ${severity.toUpperCase()} (${items.length})${c.reset}\n`

    for (const f of items) {
      output += formatFinding(f, c, sc, verbose)
    }
  }

  if (showSummary) {
    output += formatSummary(findings, c)
  }

  return output
}

function formatFinding(f, c, sc, verbose) {
  let out = ''

  const pathStr = f.path ? ` ${c.gray}(${f.path}${f.line ? `:${f.line}` : ''})${c.reset}` : ''

  out += `  ${sc[f.severity]}${SEVERITY_ICON[f.severity]}${c.reset} ${f.message}${pathStr}\n`

  if (f.suggestion) {
    out += `     ${c.dim}💡 ${f.suggestion}${c.reset}\n`
  }

  if (verbose && f.metadata) {
    const meta = { ...f.metadata }
    delete meta.message
    delete meta.severity
    delete meta.type
    delete meta.path
    delete meta.line
    delete meta.suggestion
    if (Object.keys(meta).length > 0) {
      out += `     ${c.gray}${JSON.stringify(meta, null, 2).split('\n').join('\n     ')}${c.reset}\n`
    }
  }

  // Special formatting for collisions
  if (f.type === 'routing-collision' && f.skillA && f.skillB) {
    out += `     ${c.cyan}Skill A:${c.reset} ${f.skillA.path}\n`
    out += `     ${c.cyan}Skill B:${c.reset} ${f.skillB.path}\n`
    out += `     ${c.cyan}Similarity:${c.reset} ${(f.similarity * 100).toFixed(1)}%\n`
    if (f.skillA.triggers) {
      out += `     ${c.dim}Triggers A: ${f.skillA.triggers.map(t => `"${t.text}" (${t.type})`).join(', ')}${c.reset}\n`
    }
    if (f.skillB.triggers) {
      out += `     ${c.dim}Triggers B: ${f.skillB.triggers.map(t => `"${t.text}" (${t.type})`).join(', ')}${c.reset}\n`
    }
  }

  // Special formatting for token budget
  if (f.type === 'token-budget-global' && f.breakdown) {
    out += `     ${c.cyan}Breakdown:${c.reset}\n`
    for (const b of f.breakdown.slice(0, 10)) {
      out += `       ${b.path}: ${b.tokens} tokens\n`
    }
    if (f.breakdown.length > 10) {
      out += `       ${c.dim}... and ${f.breakdown.length - 10} more${c.reset}\n`
    }
  }

  if (f.type === 'token-budget-skill') {
    out += `     ${c.cyan}Tokens:${c.reset} ${f.tokens} / ${f.budget}\n`
  }

  return out
}

function formatSummary(findings, c) {
  const counts = {
    critical: findings.filter(f => f.severity === 'critical').length,
    high: findings.filter(f => f.severity === 'high').length,
    medium: findings.filter(f => f.severity === 'medium').length,
    low: findings.filter(f => f.severity === 'low').length,
  }

  const total = findings.length
  const hasErrors = counts.critical + counts.high > 0

  let out = `\n${c.bold}Summary:${c.reset} ${total} issue${total !== 1 ? 's' : ''} found`
  if (counts.critical) out += ` ${c.red}${counts.critical} critical${c.reset}`
  if (counts.high) out += ` ${c.red}${counts.high} high${c.reset}`
  if (counts.medium) out += ` ${c.yellow}${counts.medium} medium${c.reset}`
  if (counts.low) out += ` ${c.blue}${counts.low} low${c.reset}`

  out += `\n${hasErrors ? c.red : c.green}${hasErrors ? '✗ FAILED' : '✓ PASSED'}${c.reset}\n`

  return out
}

/**
 * Compact single-line summary for CI
 */
export function toCompact(findings) {
  const counts = {
    critical: findings.filter(f => f.severity === 'critical').length,
    high: findings.filter(f => f.severity === 'high').length,
    medium: findings.filter(f => f.severity === 'medium').length,
    low: findings.filter(f => f.severity === 'low').length,
  }
  const total = findings.length
  return `skillclash: ${total} issues (${counts.critical}C ${counts.high}H ${counts.medium}M ${counts.low}L)`
}