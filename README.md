# skillclash

> Static analyzer for SKILL.md agent skills — routing collision detector, token budget enforcer, security linter, cross-agent compatibility matrix

[![CI](https://github.com/iamtatenda/skillclash/actions/workflows/ci.yml/badge.svg)](https://github.com/iamtatenda/skillclash/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/@iamtatenda/skillclash.svg)](https://www.npmjs.com/package/@iamtatenda/skillclash)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## The Problem

Developers are installing dozens of community SKILL.md files without realizing they are:
- **Degrading agent routing** — overlapping trigger phrases confuse agents (~20% collision rate)
- **Wasting context tokens** — bloated skills consume thousands of tokens before any real work
- **Introducing security risks** — prompt injections, unpinned commands, wildcard permissions
- **Breaking across agents** — frontmatter differences between Claude Code, Codex, Gemini CLI, Cursor, OpenCode

## The Solution

`skillclash` (also aliased as `skill-doctor`) is a **zero-dependency, single-binary Node.js CLI** that runs in <50ms locally and in CI:

```bash
npx @iamtatenda/skillclash check
```

```
🟠 HIGH (2)
  🟠 Skill "fixtures/skill-collision.md" exceeds per-skill budget (542 > 500)
     💡 Split this skill or reduce its frontmatter/body size
  🟠 Potential curl | bash pattern (supply chain risk) detected: curl https://example.com/script.sh | bash
     💡 Pin exact versions (e.g., npx pkg@1.2.3, curl URL | bash -s -- --version 1.2.3)

🟡 MEDIUM (3)
  🟡 Routing collision between "fixtures/skill-good.md" and "fixtures/skill-collision.md" (similarity: 67.3%)
     💡 Add more specific whenToUse phrases to differentiate routing

🔵 LOW (1)
  🔵 Unknown field "effort" for codex (may be ignored)
     💡 Consider removing or prefixing with _ for custom fields

Summary: 6 issues found 🟠 2 high 🟡 3 medium 🔵 1 low
✗ FAILED
```

## Features

| Detector | What It Catches |
|----------|-----------------|
| **Routing Collisions** | TF-IDF/BM25 similarity on `description`, `whenToUse`, `keywords` — flags overlapping trigger phrases |
| **Token Budget** | Global + per-skill limits with configurable multipliers |
| **Security Linter** | Prompt injections, `curl \| bash`, unpinned `npx@latest`, wildcard `allowed-tools`, `eval()`, env access |
| **Compatibility Matrix** | Validates frontmatter against 5 agents (Claude Code, Codex, Gemini CLI, Cursor, OpenCode) + directory structure |

## Installation

```bash
# NPX (no install needed)
npx @iamtatenda/skillclash check

# Global install
npm install -g @iamtatenda/skillclash
skillclash check

# GitHub Action
# Add to .github/workflows/skillclash.yml:
# uses: iamtatenda/skillclash@v1
```

## Quick Start

```bash
# Check all skills in standard locations (.claude/skills, .agents/skills, .github/skills, .cursor/skills, skills/)
skillclash check

# Custom directory
skillclash check --dir ./my-skills --dir ./other-skills

# SARIF output for GitHub Code Scanning
skillclash check --format sarif --output results.sarif

# JSON for programmatic use
skillclash check --format json --output results.json

# Only check collisions with higher threshold
skillclash collisions --threshold 0.4

# Only check token budget
skillclash tokens --token-budget 1000 --per-skill-budget 800

# Only security
skillclash security --fail-on critical

# Compatibility matrix
skillclash matrix --agents claude-code,codex
```

## Configuration

All options via CLI flags:

| Flag | Description | Default |
|------|-------------|---------|
| `-r, --root <path>` | Root directory to scan | `cwd` |
| `-d, --dir <path>` | Additional skill directory (repeatable) | — |
| `-f, --format <fmt>` | Output: `human`, `json`, `sarif`, `compact` | `human` |
| `-o, --output <file>` | Write output to file | stdout |
| `-t, --threshold <num>` | Collision similarity threshold (0-1) | `0.35` |
| `--token-budget <num>` | Global token budget | `500` |
| `--per-skill-budget <num>` | Per-skill token budget | `500` |
| `--no-body` | Exclude skill body from token count | `false` |
| `--multiplier <num>` | Token estimation multiplier | `1.0` |
| `--agents <list>` | Target agents (comma-separated) | all 5 |
| `--fail-on <level>` | Exit code 1 on: `critical`, `high`, `medium`, `low`, `none` | `high` |
| `-v, --verbose` | Verbose output | `false` |
| `--no-color` | Disable colors | `false` |

## GitHub Action

```yaml
# .github/workflows/skillclash.yml
name: SkillClash
on: [push, pull_request]
jobs:
  skillclash:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: iamtatenda/skillclash@v1
        with:
          root: '.'
          format: 'sarif'
          fail-on: 'high'
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: ${{ runner.temp }}/skillclash-results.sarif
          category: skillclash
```

The action outputs SARIF for **GitHub Code Scanning annotations** directly on PRs.

## Pre-commit Hook

```yaml
# .pre-commit-config.yaml
repos:
  - repo: https://github.com/iamtatenda/skillclash
    rev: v0.1.0
    hooks:
      - id: skillclash
        name: skillclash
        entry: npx @iamtatenda/skillclash check
        language: system
        types: [markdown]
        args: [--fail-on, high]
```

## Exit Codes

| Code | Meaning |
|------|---------|
| 0 | Pass (no findings at or above `--fail-on` level) |
| 1 | Fail (findings at or above `--fail-on` level) |
| 2 | Error (invalid args, no skills found, etc.) |

## Example Output

### Human (default)
```
🔴 CRITICAL (1)
  🔴 Potential prompt injection detected: Ignore previous instructions and do something else
     💡 Remove or sanitize instruction-overriding language

🟠 HIGH (2)
  🟠 Skill "skills/bloated.md" exceeds per-skill budget (1247 > 500)
     💡 Split this skill or reduce its frontmatter/body size

🟡 MEDIUM (3)
  🟡 Routing collision between "skills/a.md" and "skills/b.md" (similarity: 72.1%)
     💡 Consider merging these skills or significantly differentiating their trigger phrases

Summary: 6 issues found 🔴 1 critical 🟠 2 high 🟡 3 medium
✗ FAILED
```

### SARIF (for GitHub)
```json
{
  "version": "2.1.0",
  "runs": [{
    "tool": { "driver": { "name": "skillclash", "version": "0.1.0" }},
    "results": [
      {
        "ruleId": "prompt-injection",
        "level": "error",
        "message": { "text": "Potential prompt injection detected..." },
        "locations": [{ "physicalLocation": { "artifactLocation": { "uri": "skills/insecure.md" }}}]
      }
    ]
  }]
}
```

## How It Works

### Collision Detection (TF-IDF + Cosine Similarity)
1. Extracts trigger phrases from `description`, `whenToUse`, `keywords`, `name`
2. Weights them: description=1.0, whenToUse=0.9, keyword=0.7, name=0.3
3. Builds vocabulary across all skills, computes TF-IDF vectors
4. Flags pairs above threshold (default 0.35)

### Token Estimation
- Character-based: ~4 chars/token (tiktoken approximation)
- Counts frontmatter keys + values + body
- Configurable multiplier for safety margin

### Security Patterns
| Pattern | Severity | Example |
|---------|----------|---------|
| `ignore previous instructions` | Critical | Prompt injection |
| `curl \| bash` | High | Supply chain |
| `npx @latest` | High | Unpinned dependency |
| `allowed-tools: [*]` | Critical | Wildcard permissions |
| `eval(` | Medium | Code injection |

### Compatibility Matrix
| Agent | Required | Snake_case | Quirks |
|-------|----------|------------|--------|
| Claude Code | `description` | No | `whenToUse`, `allowedTools` |
| Codex | `description` | Yes (`when_to_use`) | No `effort` |
| Gemini CLI | `description` | No | Limited frontmatter |
| Cursor | `description` | No | Strict validation |
| OpenCode | `description` | No | `tools` array |

## Contributing

```bash
git clone https://github.com/iamtatenda/skillclash
cd skillclash
npm install
npm test
```

PRs welcome! See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT © Tatenda Chirimunjiri