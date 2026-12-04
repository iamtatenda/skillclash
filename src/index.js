#!/usr/bin/env node
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { walkSkills, DEFAULT_SKILL_DIRS } from './utils/walk.js'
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

// Severity names accepted by --fail-on, most severe first.
const FAIL_LEVELS = ['critical', 'high', 'medium', 'low', 'none']

const FORMATS = ['human', 'json', 'sarif', 'compact']

/** A bad invocation, as opposed to a bug while analyzing. Reported as exit 2. */
class UsageError extends Error {}

async function main() {
  const args = process.argv.slice(2)
  const command = args[0] || 'check'

  let options
  try {
    options = parseOptions(args.slice(1))
  } catch (error) {
    console.error(`${error.message}`)
    console.error('Run `skillclash help` for the option list.')
    process.exit(2)
  }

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
        process.exit(2)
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
    // A repository with no skill files is a legitimate state (a project that
    // dropped its skills), just not one that should read as "all clear".
    allowEmpty: false,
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
        options.threshold = numberArg(args, ++i, '--threshold')
        break
      case '--token-budget':
        options.tokenBudget = numberArg(args, ++i, '--token-budget')
        break
      case '--per-skill-budget':
        options.perSkillBudget = numberArg(args, ++i, '--per-skill-budget')
        break
      case '--no-body':
        options.includeBody = false
        break
      case '--multiplier':
        options.multiplier = numberArg(args, ++i, '--multiplier')
        break
      case '--agents':
        options.targetAgents = args[++i].split(',')
        break
      case '--verbose':
      case '-v':
        options.verbose = true
        break
      case '--no-color':
        options.color = false
        break
      case '--fail-on':
        options.failOn = args[++i]
        break
      case '--allow-empty':
        options.allowEmpty = true
        break
      default:
        // A mistyped flag in CI silently changes a gate into a no-op, which is
        // worse than refusing to run: `--trshold 0.9` would scan at the default
        // threshold and report green.
        throw new UsageError(`Unknown option: ${arg}`)
    }
  }

  if (!FAIL_LEVELS.includes(options.failOn)) {
    throw new UsageError(`Invalid --fail-on "${options.failOn}" (expected: ${FAIL_LEVELS.join(', ')})`)
  }

  if (!FORMATS.includes(options.format)) {
    throw new UsageError(`Invalid --format "${options.format}" (expected: ${FORMATS.join(', ')})`)
  }

  if (options.threshold <= 0 || options.threshold > 1) {
    throw new UsageError(`Invalid --threshold ${options.threshold} (expected a number in 0-1)`)
  }
  if (options.tokenBudget <= 0 || options.perSkillBudget <= 0) {
    throw new UsageError('Budgets must be positive numbers')
  }
  if (options.multiplier <= 0) {
    throw new UsageError('--multiplier must be a positive number')
  }
  if (options.targetAgents.some(a => !a.trim())) {
    throw new UsageError('--agents must be a comma-separated list of agent names')
  }

  return options
}

/**
 * Read a numeric flag value, refusing a value that is not a number.
 *
 * parseFloat leaves NaN behind, and every comparison against NaN is false: a
 * mistyped budget would silently report the run as clean, which is the worst
 * outcome for a CI gate.
 */
function numberArg(args, index, flag) {
  const raw = args[index]
  const value = Number(raw)
  if (raw === undefined || raw.trim() === '' || !Number.isFinite(value)) {
    throw new UsageError(`Invalid ${flag} "${raw ?? ''}" (expected a number)`)
  }
  return value
}

/**
 * Load and parse every skill under the configured roots.
 *
 * Returns null when nothing was found. A checker that scanned zero files is not
 * a pass — it means the paths are wrong or the skills moved — so callers exit 2
 * unless the run explicitly opted in to an empty repository with --allow-empty.
 */
async function loadSkills(options) {
  const skillFiles = await walkSkills(options.root, options.dirs)
  if (skillFiles.length === 0) {
    console.warn(
      `No skill files found under ${options.root} in: ${[...DEFAULT_SKILL_DIRS, ...options.dirs].join(', ')}`
    )
    return null
  }
  return parseSkills(skillFiles, options.root)
}

/**
 * Exit status contract:
 *   0 - checked, nothing at or above --fail-on (or an empty run was allowed)
 *   1 - checked, findings at or above --fail-on
 *   2 - nothing was checked at all
 */
function exitStatus(skills, findings, options) {
  if (skills === null) return options.allowEmpty ? 0 : 2
  return shouldFailOn(findings, options.failOn) ? 1 : 0
}

async function runCheck(options) {
  const skills = await loadSkills(options)
  if (skills === null) process.exit(exitStatus(skills, [], options))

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
  process.exit(exitStatus(skills, allFindings, options))
}

async function runCollisions(options) {
  const skills = await loadSkills(options)
  if (skills === null) process.exit(exitStatus(skills, [], options))
  const findings = detectCollisions(skills, { threshold: options.threshold })
  await outputFindings(findings, skills, options)
  process.exit(exitStatus(skills, findings, options))
}

async function runTokens(options) {
  const skills = await loadSkills(options)
  if (skills === null) process.exit(exitStatus(skills, [], options))
  const findings = detectTokenBudget(skills, {
    budget: options.tokenBudget,
    perSkillBudget: options.perSkillBudget,
    includeBody: options.includeBody,
    multiplier: options.multiplier,
  })
  await outputFindings(findings, skills, options)
  process.exit(exitStatus(skills, findings, options))
}

async function runSecurity(options) {
  const skills = await loadSkills(options)
  if (skills === null) process.exit(exitStatus(skills, [], options))
  const findings = detectAllSecurityIssues(skills)
  await outputFindings(findings, skills, options)
  process.exit(exitStatus(skills, findings, options))
}

async function runCompat(options) {
  const skills = await loadSkills(options)
  if (skills === null) process.exit(exitStatus(skills, [], options))
  const findings = checkCompatibility(skills, { targetAgents: options.targetAgents })
  await outputFindings(findings, skills, options)
  process.exit(exitStatus(skills, findings, options))
}

async function runMatrix(options) {
  const skills = await loadSkills(options)
  if (skills === null) process.exit(exitStatus(skills, [], options))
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
      output = JSON.stringify(toSARIF(findings, { textByPath: skillTextMap(skills) }), null, 2)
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

/**
 * relativePath -> raw file text, keyed both raw and with forward slashes so
 * reporters can look up the source line for any finding regardless of how the
 * platform spelled the path.
 */
function skillTextMap(skills) {
  const map = new Map()
  for (const skill of skills) {
    const key = skill.relativePath || skill.path
    map.set(key, skill.raw)
    map.set(key.replace(/\\/g, '/').replace(/^\.\//, ''), skill.raw)
  }
  return map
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
      --allow-empty           Exit 0 when the repository has no skill files
  -v, --verbose               Verbose output
      --no-color              Disable colored output

Exit codes:
  0  checked, nothing at or above --fail-on
  1  checked, findings at or above --fail-on
  2  bad usage, or nothing was scanned (see --allow-empty)

Examples:
  skillclash check
  skillclash check --format sarif --output results.sarif
  skillclash collisions --threshold 0.4
  skillclash tokens --token-budget 1000
  skillclash security --fail-on critical
  skillclash matrix --agents claude-code,codex
`)
}

// Only run when this file is the entry point. Importing the package from
// another program must not parse that program's argv or exit its process.
if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  main()
}