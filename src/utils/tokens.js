/**
 * Token estimation utilities
 * Approximates token counts without external dependencies
 * Based on tiktoken-style estimation: ~4 chars per token for English
 */

// Rough token estimation constants
const CHARS_PER_TOKEN = 4
const WORDS_PER_TOKEN = 0.75

/**
 * Estimate token count for a string
 */
export function estimateTokens(text) {
  if (!text) return 0
  // Use character-based estimation for accuracy
  return Math.ceil(text.length / CHARS_PER_TOKEN)
}

/**
 * Estimate tokens for a skill (frontmatter + body)
 */
export function estimateSkillTokens(skill) {
  let total = 0

  // Frontmatter keys and values
  if (skill.frontmatter) {
    for (const [key, value] of Object.entries(skill.frontmatter)) {
      total += estimateTokens(key)
      if (typeof value === 'string') {
        total += estimateTokens(value)
      } else if (Array.isArray(value)) {
        for (const v of value) {
          total += estimateTokens(String(v))
        }
      } else if (value && typeof value === 'object') {
        total += estimateTokens(JSON.stringify(value))
      }
    }
  }

  // Body content
  if (skill.body) {
    total += estimateTokens(skill.body)
  }

  return total
}

/**
 * Calculate total token budget for all skills
 */
export function calculateTokenBudget(skills, options = {}) {
  const { includeBody = true, multiplier = 1.0 } = options

  let total = 0
  const breakdown = []

  for (const skill of skills) {
    const skillTokens = estimateSkillTokens(skill)
    const adjusted = Math.ceil(skillTokens * multiplier)
    total += adjusted
    breakdown.push({
      path: skill.relativePath || skill.path,
      tokens: adjusted,
      frontmatterTokens: estimateTokens(JSON.stringify(skill.frontmatter || {})),
      bodyTokens: includeBody && skill.body ? estimateTokens(skill.body) : 0,
    })
  }

  return { total, breakdown }
}

/**
 * Check if token budget is exceeded
 */
export function checkTokenBudget(skills, budget, options = {}) {
  const { total, breakdown } = calculateTokenBudget(skills, options)
  return {
    passed: total <= budget,
    total,
    budget,
    remaining: budget - total,
    exceededBy: total > budget ? total - budget : 0,
    breakdown,
  }
}