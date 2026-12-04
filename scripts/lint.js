#!/usr/bin/env node
/**
 * Zero-dependency lint: syntax-check every source and test file, and enforce
 * the project's central claim that nothing outside Node is imported.
 *
 * `npm test` proves behaviour; this proves the packaging promise. A stray
 * `import chalk from 'chalk'` would otherwise only surface for whoever clones
 * the repo and runs it without an install step.
 */

import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const ROOT = resolve(import.meta.dirname, '..')
const CHECKED_DIRS = ['src', 'test', 'scripts']

// `node:` prefix is explicit; bare builtins are allowed but flagged below too.
// A builtin subpath (fs/promises, assert/strict, test/reporters) resolves to the
// builtin named by its first segment, so that is what is checked.
const BUILTINS = new Set([
  'assert', 'async_hooks', 'buffer', 'child_process', 'cluster', 'console',
  'constants', 'crypto', 'dgram', 'diagnostics_channel', 'dns', 'domain',
  'events', 'fs', 'http', 'http2', 'https', 'inspector', 'module', 'net',
  'os', 'path', 'perf_hooks', 'process', 'punycode', 'querystring', 'readline',
  'repl', 'sea', 'stream', 'string_decoder', 'sys', 'test', 'timers', 'tls',
  'trace_events', 'tty', 'url', 'util', 'v8', 'vm', 'wasi', 'worker_threads', 'zlib',
])

const IMPORT_RE = /(?:^|\n)\s*(?:import\s|export\s+from\s)[^\n]*?from\s+['"]([^'"]+)['"]/g
const DYNAMIC_IMPORT_RE = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g

async function jsFiles(dir) {
  const out = []
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (err) {
    if (err.code === 'ENOENT') return out
    throw err
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await jsFiles(full))
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full)
  }
  return out
}

function specifiers(source) {
  const found = []
  for (const re of [IMPORT_RE, DYNAMIC_IMPORT_RE]) {
    for (const match of source.matchAll(re)) found.push(match[1])
  }
  return found
}

async function main() {
  const problems = []
  let checked = 0

  for (const dir of CHECKED_DIRS) {
    for (const file of await jsFiles(join(ROOT, dir))) {
      checked++
      const rel = file.slice(ROOT.length + 1).replace(/\\/g, '/')

      const syntax = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
      if (syntax.status !== 0) {
        const message = (syntax.stderr || '').split('\n').slice(0, 4).join('\n')
        problems.push(`${rel}: syntax error\n${message}`)
        continue
      }

      const source = await readFile(file, 'utf8')
      for (const spec of specifiers(source)) {
        if (spec.startsWith('.') || spec.startsWith('/')) continue
        const bare = spec.replace(/^node:/, '')
        if (!BUILTINS.has(bare.split('/')[0])) {
          problems.push(`${rel}: non-builtin import "${spec}" (this project is zero-dependency)`)
        }
      }
    }
  }

  if (problems.length) {
    console.error(`\n${problems.length} problem(s) in ${checked} files:\n`)
    for (const p of problems) console.error(`  ${p}`)
    process.exit(1)
  }

  console.log(`lint: ${checked} files checked, no external imports, no syntax errors`)
}

main().catch(err => {
  console.error(`lint crashed: ${err.message}`)
  process.exit(1)
})
