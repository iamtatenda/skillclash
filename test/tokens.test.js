import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { estimateTokens, estimateSkillTokens, calculateTokenBudget, checkTokenBudget } from '../src/utils/tokens.js'

describe('estimateTokens', () => {
  it('estimates tokens for string', () => {
    const tokens = estimateTokens('Hello world')
    assert.ok(tokens > 0)
  })

  it('returns 0 for empty', () => {
    assert.strictEqual(estimateTokens(''), 0)
    assert.strictEqual(estimateTokens(null), 0)
  })

  it('scales with length', () => {
    const short = estimateTokens('Hi')
    const long = estimateTokens('Hi '.repeat(100))
    assert.ok(long > short * 50)
  })
})

describe('estimateSkillTokens', () => {
  it('counts frontmatter and body', () => {
    const skill = {
      frontmatter: { name: 'Test', description: 'A test skill' },
      body: 'Body content here',
    }
    const tokens = estimateSkillTokens(skill)
    assert.ok(tokens > 0)
  })

  it('handles arrays in frontmatter', () => {
    const skill = {
      frontmatter: { tags: ['a', 'b', 'c'] },
      body: '',
    }
    const tokens = estimateSkillTokens(skill)
    assert.ok(tokens > 0)
  })
})

describe('calculateTokenBudget', () => {
  it('returns total and breakdown', () => {
    const skills = [
      { relativePath: 'a.md', frontmatter: { desc: 'short' }, body: 'body' },
      { relativePath: 'b.md', frontmatter: { desc: 'another' }, body: 'body' },
    ]
    const { total, breakdown } = calculateTokenBudget(skills)
    assert.strictEqual(breakdown.length, 2)
    assert.ok(total > 0)
    assert.ok(breakdown[0].tokens > 0)
  })
})

describe('checkTokenBudget', () => {
  it('passes when under budget', () => {
    const skills = [
      { relativePath: 'a.md', frontmatter: { desc: 'short' }, body: 'body' },
    ]
    const result = checkTokenBudget(skills, 1000)
    assert.strictEqual(result.passed, true)
    assert.strictEqual(result.remaining, 1000 - result.total)
  })

  it('fails when over budget', () => {
    const skills = [
      { relativePath: 'a.md', frontmatter: { desc: 'x'.repeat(1000) }, body: 'y'.repeat(1000) },
    ]
    const result = checkTokenBudget(skills, 100)
    assert.strictEqual(result.passed, false)
    assert.ok(result.exceededBy > 0)
  })
})