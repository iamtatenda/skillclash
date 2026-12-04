import { readFile } from 'node:fs/promises'
import { parseFrontmatter, extractTriggers } from './frontmatter.js'

/**
 * Read skill files from disk and parse them into the shape detectors expect:
 * { path, relativePath, dir, frontmatter, body, raw, triggers }
 */
export async function parseSkills(files, rootDir) {
  const skills = []

  for (const file of files) {
    try {
      const raw = await readFile(file.path, 'utf-8')
      skills.push(buildSkill({ ...file, raw }))
    } catch (error) {
      if (error.code === 'ENOENT') continue
      throw error
    }
  }

  return skills
}

/**
 * Build a skill object from already-read content.
 * Used by tests and by callers that have the text in hand.
 */
export function buildSkill(file) {
  const { frontmatter, body } = parseFrontmatter(file.raw)
  return {
    path: file.path,
    relativePath: file.relativePath,
    dir: file.dir ?? '',
    frontmatter,
    body,
    raw: file.raw,
    triggers: extractTriggers(frontmatter),
  }
}

/**
 * The frontmatter a detector should inspect.
 *
 * Detectors receive skills that may have been parsed from disk or handed over
 * as raw text by a test or an embedding caller. Falling back to parsing `raw`
 * keeps the frontmatter-level checks working in both cases instead of silently
 * reporting nothing.
 */
export function resolveFrontmatter(skill) {
  if (skill.frontmatter && Object.keys(skill.frontmatter).length > 0) return skill.frontmatter
  if (typeof skill.raw === 'string' && skill.raw.startsWith('---')) {
    return parseFrontmatter(skill.raw).frontmatter
  }
  return skill.frontmatter || {}
}

export { parseFrontmatter, extractTriggers }
