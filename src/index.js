#!/usr/bin/env node
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { walkSkills } from './utils/walk.js'
import { parseSkills } from './parse/index.js'
import { detectCollisions } from './detect/collisions.js'
import { detectTokenBudget } from './detect/tokens.js'
import { detectAllSecurityIssues } from './detect/security.js'
import { checkCompatibility, generateCompatMatrix } from './detect/compat.js'
import { toSARIF } from './report/sarif.js'
import { toJSON } from './report/json.js'
import { toHuman, toCompact } from './report/human.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const VERSION = '0.1.0'

async function main() {
  const args = process.argv.slice(2)
  const command = args[0] || 'check'

  const options = parseOptions(args.slice(1))

  try {
    switch (command) {
      case 'check':
        await runCheck(options)
        break
      case 'collisions':
        await runCollisions(options)
        break
      case 'tokens':
        await runTokens(options)
        break
      case 'security':
        await runSecurity(options)
        break
      case 'compat':
        await runCompat(options)
        break
      case 'matrix':
        await runMatrix(options)
        break
      case 'version':
      case '--version':
      case '-v':
        console.log(VERSION)
        break
      case 'help':
      case '--help':
      case '-h':
        printHelp()
        break
      default:
        console.error(`Unknown command: ${command}`)
        printHelp()
        process.exit(1)
    }
  } catch (error) {
    console.error(`Error: ${error.message}`)
    if (options.verbose) console.error(error.stack)
    process.exit(1)
  }
}

function parseOptions(args) {
  const options = {
    root: process.cwd(),
    dirs: [],
    format: 'human',
    output: null,
    threshold: 0.35,
    tokenBudget: 500,
    perSkillBudget: 500,
    includeBody: true,
    multiplier: 1.0,
    targetAgents: ['claude-code', 'codex', 'gemini-cli', 'cursor', 'opencode'],
    verbose: false,
    color: true,
    failOn: 'high', // critical, high, medium, low, none
  }

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    switch (arg) {
      case '--root':
      case '-r':
        options.root = resolve(args[++i])
        break
      case '--dir':
      case '-d':
        options.dirs.push(args[++i])
        break
      case '--format':
      case '-f':
        options.format = args[++i]
        break
      case '--output':
      case '-o':
        options.output = args[++i]
        break
      case '--threshold':
      case '-t':
        options.threshold = parseFloat(args[++i])
        break
      case '--token-budget':
        options.tokenBudget = parseInt(args[++i], 10)
        break
      case '--per-skill-budget':
        options.perSkillBudget = parseInt(args[++i], 10)
        break
      case '--no-body':
        options.includeBody = false
        break
      case '--multiplier':
        options.multiplier = parseFloat(args[++i])
        break
      case '--agents':
        options.targetAgents = args[++i].split(',')
        break
      case '--verbose':
        options.verbose = true
        break
      case '--no-color':
        options.color = false
        break
      case '--fail-on':
        options.failOn = args[++i]
        break
    }
  }

  return options
}

async function loadSkills(options) {
  const skillFiles = await walkSkills(options.root, options.dirs)
  if (skillFiles.length === 0) {
    console.warn('No skill files found. Check --dir or --root options.')
    return []
  }
  const skills = await parseSkills(skillFiles, options.root)
  return skills
}

async function runCheck(options) {
  const skills = await loadSkills(options)
  if (skills.length === 0) return

  const allFindings = []

  // Run all detectors
  allFindings.push(...detectCollisions(skills, { threshold: options.threshold }))
  allFindings.push(...detectTokenBudget(skills, {
    budget: options.tokenBudget,
    perSkillBudget: options.perSkillBudget,
    includeBody: options.includeBody,
    multiplier: options.multiplier,
  }))
  allFindings.push(...detectAllSecurityIssues(skills))
  allFindings.push(...checkCompatibility(skills, { targetAgents: options.targetAgents }))

  // Output
  await outputFindings(allFindings, skills, options)

  // Exit code based on fail-on
  const shouldFail = shouldFailOn(allFindings, options.failOn)
  process.exit(shouldFail ? 1 : 0)
}

async function runCollisions(options) {
  const skills = await loadSkills(options)
  if (skills.length === 0) return
  const findings = detectCollisions(skills, { threshold: options.threshold })
  await outputFindings(findings, skills, options)
  process.exit(shouldFailOn(findings, options.failOn) ? 1 : 0)
}

async function runTokens(options) {
  const skills = await loadSkills(options)
  if (skills.length === 0) return
  const findings = detectTokenBudget(skills, {
    budget: options.tokenBudget,
    perSkillBudget: options.perSkillBudget,
    includeBody: options.includeBody,
    multiplier: options.multiplier,
  })
  await outputFindings(findings, skills, options)
  process.exit(shouldFailOn(findings, options.failOn) ? 1 : 0)
}

async function runSecurity(options) {
  const skills = await loadSkills(options)
  if (skills.length === 0) return
  const findings = detectAllSecurityIssues(skills)
  await outputFindings(findings, skills, options)
  process.exit(shouldFailOn(findings, options.failOn) ? 1 : 0)
}

async function runCompat(options) {
  const skills = await loadSkills(options)
  if (skills.length === 0) return
  const findings = checkCompatibility(skills, { targetAgents: options.targetAgents })
  await outputFindings(findings, skills, options)
  process.exit(shouldFailOn(findings, options.failOn) ? 1 : 0)
}

async function runMatrix(options) {
  const skills = await loadSkills(options)
  if (skills.length === 0) return
  const matrix = generateCompatMatrix(skills, { targetAgents: options.targetAgents })
  const output = JSON.stringify(matrix, null, 2)
  if (options.output) {
    await import('node:fs/promises').then(fs => fs.writeFile(options.output, output))
  } else {
    console.log(output)
  }
}

async function outputFindings(findings, skills, options) {
  let output = ''

  switch (options.format) {
    case 'sarif':
      output = JSON.stringify(toSARIF(findings), null, 2)
      break
    case 'json':
      output = JSON.stringify(toJSON(findings, { skills }), null, 2)
      break
    case 'compact':
      output = toCompact(findings)
      break
    case 'human':
    default:
      output = toHuman(findings, { color: options.color, verbose: options.verbose })
      break
  }

  if (options.output) {
    const fs = await import('node:fs/promises')
    await fs.writeFile(options.output, output)
    console.log(`Results written to ${options.output}`)
  } else {
    console.log(output)
  }
}

function shouldFailOn(findings, failOn) {
  if (failOn === 'none') return false
  const levels = ['critical', 'high', 'medium', 'low']
  const failIndex = levels.indexOf(failOn)
  if (failIndex === -1) return false
  return findings.some(f => levels.indexOf(f.severity) <= failIndex)
}

function printHelp() {
  console.log(`
${VERSION} - Static analyzer for SKILL.md agent skills

Usage: skillclash <command> [options]

Commands:
  check         Run all checks (default)
  collisions    Check routing collisions only
  tokens        Check token budget only
  security      Check security issues only
  compat        Check cross-agent compatibility only
  matrix        Output compatibility matrix as JSON
  version       Show version
  help          Show this help

Options:
  -r, --root <path>           Root directory to scan (default: cwd)
  -d, --dir <path>            Additional skill directory (can repeat)
  -f, --format <fmt>          Output format: human, json, sarif, compact (default: human)
  -o, --output <file>         Write output to file
  -t, --threshold <num>       Collision similarity threshold 0-1 (default: 0.35)
      --token-budget <num>    Global token budget (default: 500)
      --per-skill-budget <num> Per-skill token budget (default: 500)
      --no-body               Exclude skill body from token count
      --multiplier <num>      Token estimation multiplier (default: 1.0)
      --agents <list>         Comma-separated target agents (default: all)
      --fail-on <level>       Fail on severity: critical, high, medium, low, none (default: high)
  -v, --verbose               Verbose output
      --no-color              Disable colored output

Examples:
  skillclash check
  skillclash check --format sarif --output results.sarif
  skillclash collisions --threshold 0.4
  skillclash tokens --token-budget 1000
  skillclash security --fail-on critical
  skillclash matrix --agents claude-code,codex
`)
}

main()