/**
 * JSON output formatter
 */

export function toJSON(findings, options = {}) {
  const { includeMetadata = true, skills = [] } = options

  const summary = {
    total: findings.length,
    bySeverity: {
      critical: findings.filter(f => f.severity === 'critical').length,
      high: findings.filter(f => f.severity === 'high').length,
      medium: findings.filter(f => f.severity === 'medium').length,
      low: findings.filter(f => f.severity === 'low').length,
    },
    byType: {},
  }

  for (const f of findings) {
    summary.byType[f.type] = (summary.byType[f.type] || 0) + 1
  }

  const result = {
    summary,
    findings: findings.map(f => ({
      type: f.type,
      severity: f.severity,
      message: f.message,
      path: f.path,
      line: f.line,
      suggestion: f.suggestion,
      metadata: f,
    })),
  }

  if (includeMetadata) {
    result.metadata = {
      tool: 'skillclash',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
      skillsAnalyzed: skills.length,
      skillPaths: skills.map(s => s.relativePath || s.path),
    }
  }

  return result
}