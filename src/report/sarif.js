/**
 * SARIF 2.1.0 output formatter for GitHub PR annotations
 */

export function toSARIF(findings, options = {}) {
  const { toolName = 'skillclash', version = '0.1.0' } = options

  const results = findings.map(f => ({
    ruleId: f.type,
    level: severityToLevel(f.severity),
    message: { text: f.message },
    locations: f.path ? [{
      physicalLocation: {
        artifactLocation: { uri: f.path },
        region: f.line ? { startLine: f.line } : undefined,
      },
    }] : [],
    properties: {
      ...f,
      tags: ['skillclash', f.type],
    },
  }))

  return {
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [{
      tool: {
        driver: {
          name: toolName,
          version,
          informationUri: 'https://github.com/iamtatenda/skillclash',
          rules: [...new Set(findings.map(f => f.type))].map(type => ({
            id: type,
            name: type,
            shortDescription: { text: type },
            defaultConfiguration: { level: 'warning' },
          })),
        },
      },
      results,
      columnKind: 'utf16',
    }],
  }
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