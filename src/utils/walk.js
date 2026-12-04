import { readdir, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'

// Default skill directory locations across agents
export const DEFAULT_SKILL_DIRS = [
  '.claude/skills',
  '.agents/skills',
  '.github/skills',
  '.cursor/skills',
  'skills',
]

/**
 * Recursively walk a directory for .md files
 */
export async function walkSkills(rootDir, customDirs = []) {
  const dirs = [...new Set([...DEFAULT_SKILL_DIRS, ...customDirs])]
  const skills = []

  for (const dir of dirs) {
    const fullPath = resolve(rootDir, dir)
    try {
      const found = await walkDir(fullPath, rootDir)
      skills.push(...found)
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
  }

  return skills
}

async function walkDir(dir, rootDir) {
  const skills = []
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return skills
  }

  for (const entry of entries) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      skills.push(...await walkDir(fullPath, rootDir))
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      skills.push({
        path: fullPath,
        relativePath: fullPath.slice(rootDir.length + 1),
        dir: dir.slice(rootDir.length + 1),
      })
    }
  }
  return skills
}

/**
 * Read and parse a skill file
 */
export async function readSkillFile(filePath) {
  const { readFile } = await import('node:fs/promises')
  const content = await readFile(filePath, 'utf-8')
  return content
}