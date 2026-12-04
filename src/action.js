#!/usr/bin/env node
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { walkSkills } from './utils/walk.js'
import { parseSkills } from './parse/index.js'
import { detectCollisions } from './detect/collisions.js'
import { detectTokenBudget } from './detect/tokens.js'
import { detectAllSecurityIssues } from './detect/security.js'
import { checkCompatibility } from './detect/compat.js'
import { toSARIF } from './report/sarif.js'
import { toJSON } from './report/json.js'
import { toHuman } from './report/human.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

async function main() {
  const core = await import('@actions/core')
  const github = await import('@actions/github')

  try {
    const inputs = {
      root: core.getInput('root') || '.',
      dirs: core.getInput('dirs') ? core.getInput('dirs').split(',').map(d => d.trim()) : [],
      format: core.getInput('format') || 'sarif',
      threshold: parseFloat(core.getInput('threshold') || '0.35'),
      tokenBudget: parseInt(core.getInput('token-budget') || '500', 10),
      perSkillBudget: parseInt(core.getInput('per-skill-budget') || '500', 10),
      failOn: core.getInput('fail-on') || 'high',
      args: core.getInput('args') || '',
    }

    const root = resolve(process.cwd(), inputs.root)

    // Load skills
    const skillFiles = await walkSkills(root, inputs.dirs)
    if (skillFiles.length === 0) {
      core.warning('No skill files found')
      core.setOutput('exit-code', 0)
      return
    }

    const skills = await parseSkills(skillFiles, root)

    // Run detectors
    const allFindings = []
    allFindings.push(...detectCollisions(skills, { threshold: inputs.threshold }))
    allFindings.push(...detectTokenBudget(skills, {
      budget: inputs.tokenBudget,
      perSkillBudget: inputs.perSkillBudget,
      includeBody: true,
      multiplier: 1.0,
    }))
    allFindings.push(...detectAllSecurityIssues(skills))
    allFindings.push(...checkCompatibility(skills, { targetAgents: ['claude-code', 'codex', 'gemini-cli', 'cursor', 'opencode'] }))

    // Output SARIF for GitHub Code Scanning
    if (inputs.format === 'sarif') {
      const sarif = toSARIF(allFindings)
      const sarifPath = resolve(process.env.RUNNER_TEMP || '/tmp', 'skillclash-results.sarif')
      await import('node:fs/promises').then(fs => fs.writeFile(sarifPath, JSON.stringify(sarif, null, 2)))
      core.setOutput('sarif', sarifPath)
      core.info(`SARIF written to ${sarifPath}`)
    }

    // Output JSON
    const json = toJSON(allFindings, { skills })
    const jsonPath = resolve(process.env.RUNNER_TEMP || '/tmp', 'skillclash-results.json')
    await import('node:fs/promises').then(fs => fs.writeFile(jsonPath, JSON.stringify(json, null, 2)))
    core.setOutput('json', jsonPath)

    // Print human-readable to logs
    console.log(toHuman(allFindings, { color: false, verbose: true }))

    // Determine exit code
    const shouldFail = allFindings.some(f => {
      const levels = ['critical', 'high', 'medium', 'low']
      const failIndex = levels.indexOf(inputs.failOn)
      return failIndex !== -1 && levels.indexOf(f.severity) <= failIndex
    })

    core.setOutput('exit-code', shouldFail ? 1 : 0)
    process.exit(shouldFail ? 1 : 0)
  } catch (error) {
    core.setFailed(error.message)
    process.exit(1)
  }
}

main()