import { readSkillFile } from '../utils/walk.js'
import { parseFrontmatter, extractTriggers } from './frontmatter.js'

/**
 * Parse a single skill file into structured object
 */
export async function parseSkill(filePath, rootDir) {
  const content = await readSkillFile(filePath)
  const { frontmatter, body, raw } = parseFrontmatter(content)
  const triggers = extractTriggers(frontmatter)

  const relativePath = filePath.slice(rootDir.length + 1)
  const dir = relativePath.split(/[/\\]/).slice(0, -1).join('/')

  return {
    path: filePath,
    relativePath,
    dir,
    frontmatter,
    body,
    raw,
    triggers,
  }
}

/**
 * Parse multiple skill files
 */
export async function parseSkills(skillFiles, rootDir) {
  const skills = []
  for (const file of skillFiles) {
    try {
      skills.push(await parseSkill(file.path, rootDir))
    } catch (e) {
      skills.push({
        path: file.path,
        relativePath: file.relativePath,
        dir: file.dir,
        frontmatter: {},
        body: '',
        raw: '',
        triggers: [],
        error: e.message,
      })
    }
  }
  return skills
}