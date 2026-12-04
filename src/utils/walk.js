import { readdir, stat } from 'node:fs/promises'
import { join, resolve, relative } from 'node:path'

// Default skill directory locations across agents
export const DEFAULT_SKILL_DIRS = [
  '.claude/skills',
  '.agents/skills',
  '.github/skills',
  '.cursor/skills',
  'skills',
]

/**
 * Recursively walk a directory for .md files.
 *
 * `rootDir` is resolved first: relative paths are sliced against a relative
 * root otherwise, which produces absolute paths wearing relativePath's clothes
 * and breaks SARIF artifact URIs (`--root .` is the common case).
 */
export async function walkSkills(rootDir, customDirs = []) {
  const root = resolve(rootDir)
  const dirs = [...new Set([...DEFAULT_SKILL_DIRS, ...customDirs])]
  const skills = []

  for (const dir of dirs) {
    const fullPath = resolve(root, dir)
    try {
      const found = await walkDir(fullPath, root)
      skills.push(...found)
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
  }

  return dedupe(skills)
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
        relativePath: relative(rootDir, fullPath),
        dir: relative(rootDir, dir),
      })
    }
  }
  return skills
}

/**
 * Two configured directories can resolve to the same file
 * (`--dir skills` plus the default `skills`), and a finding reported twice for
 * one file is noise.
 */
function dedupe(skills) {
  const byPath = new Map()
  for (const skill of skills) {
    if (!byPath.has(skill.path)) byPath.set(skill.path, skill)
  }
  return [...byPath.values()]
}

/**
 * Read and parse a skill file
 */
export async function readSkillFile(filePath) {
  const { readFile } = await import('node:fs/promises')
  const content = await readFile(filePath, 'utf-8')
  return content
}