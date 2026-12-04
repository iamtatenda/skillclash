import { checkTokenBudget, calculateTokenBudget } from '../utils/tokens.js'

/**
 * Detect token budget violations
 */
export function detectTokenBudget(skills, options = {}) {
  const {
    budget = 500,
    perSkillBudget = 500,
    includeBody = true,
    multiplier = 1.0,
  } = options

  const findings = []

  // Global budget check
  const globalCheck = checkTokenBudget(skills, budget, { includeBody, multiplier })
  if (!globalCheck.passed) {
    findings.push({
      type: 'token-budget-global',
      severity: 'high',
      message: `Total skill tokens (${globalCheck.total}) exceed budget (${budget}) by ${globalCheck.total - budget}`,
      total: globalCheck.total,
      budget,
      exceededBy: globalCheck.total - budget,
      breakdown: globalCheck.breakdown,
      suggestion: `Remove or consolidate skills, or increase budget with --token-budget flag`,
    })
  }

  // Per-skill budget check
  const { breakdown } = calculateTokenBudget(skills, { includeBody, multiplier })
  for (const skill of breakdown) {
    if (skill.tokens > perSkillBudget) {
      findings.push({
        type: 'token-budget-skill',
        severity: 'medium',
        message: `Skill "${skill.path}" exceeds per-skill budget (${skill.tokens} > ${perSkillBudget})`,
        path: skill.path,
        tokens: skill.tokens,
        budget: perSkillBudget,
        exceededBy: skill.tokens - perSkillBudget,
        suggestion: `Split this skill or reduce its frontmatter/body size`,
      })
    }
  }

  return findings
}

/**
 * Get token stats for reporting
 */
export function getTokenStats(skills, options = {}) {
  const { includeBody = true, multiplier = 1.0 } = options
  return calculateTokenBudget(skills, { includeBody, multiplier })
}