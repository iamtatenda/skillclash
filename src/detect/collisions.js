import { findCollisions, prepareSkillForSimilarity } from '../utils/similarity.js'
import { extractTriggers } from '../parse/frontmatter.js'
import { resolveFrontmatter } from '../parse/index.js'

/**
 * Detect routing collisions between skills
 * Returns array of collision findings
 */
export function detectCollisions(skills, options = {}) {
  const { threshold = 0.35, minWeight = 0.3 } = options

  // Prepare skills with triggers
  const preparedSkills = skills.map(skill => {
    const frontmatter = resolveFrontmatter(skill)
    const triggers = skill.triggers?.length ? skill.triggers : extractTriggers(frontmatter)
    return prepareSkillForSimilarity({
      ...skill,
      frontmatter,
      triggers,
    })
  })

  // Filter out skills with no meaningful triggers
  const validSkills = preparedSkills.filter(s =>
    s.triggers.some(t => t.weight >= minWeight)
  )

  if (validSkills.length < 2) {
    return []
  }

  // Find collisions
  const collisions = findCollisions(validSkills, threshold)

  return collisions.map(c => ({
    type: 'routing-collision',
    severity: c.similarity > 0.6 ? 'high' : c.similarity > 0.45 ? 'medium' : 'low',
    message: `Routing collision between "${c.skillA.relativePath}" and "${c.skillB.relativePath}" (similarity: ${(c.similarity * 100).toFixed(1)}%)`,
    // A collision belongs to two files. Report both so the SARIF result carries
    // two locations instead of guessing a file that does not exist.
    paths: [c.skillA.relativePath, c.skillB.relativePath],
    path: c.skillA.relativePath,
    skillA: {
      path: c.skillA.relativePath,
      triggers: c.skillA.triggers.map(t => ({ text: t.text, weight: t.weight, type: t.type })),
    },
    skillB: {
      path: c.skillB.relativePath,
      triggers: c.skillB.triggers.map(t => ({ text: t.text, weight: t.weight, type: t.type })),
    },
    similarity: c.similarity,
    threshold,
    suggestion: generateCollisionSuggestion(c),
  }))
}

function generateCollisionSuggestion(collision) {
  const sim = collision.similarity
  if (sim > 0.7) {
    return 'Consider merging these skills or significantly differentiating their trigger phrases'
  } else if (sim > 0.5) {
    return 'Add more specific whenToUse phrases to differentiate routing'
  } else {
    return 'Review trigger phrases for potential ambiguity'
  }
}

/**
 * Group collisions by skill for reporting
 */
export function groupCollisionsBySkill(collisions) {
  const grouped = new Map()

  for (const c of collisions) {
    for (const skill of [c.skillA, c.skillB]) {
      if (!grouped.has(skill.path)) {
        grouped.set(skill.path, [])
      }
      grouped.get(skill.path).push({
        otherSkill: c.skillA.path === skill.path ? c.skillB.path : c.skillA.path,
        similarity: c.similarity,
        severity: c.severity,
      })
    }
  }

  return Object.fromEntries(grouped)
}