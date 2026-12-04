import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { parseFrontmatter, extractTriggers } from '../src/parse/frontmatter.js'

describe('parseFrontmatter', () => {
  it('parses basic frontmatter', () => {
    const content = `---\nname: Test\nvalue: 123\n---\nBody content`
    const result = parseFrontmatter(content)
    assert.strictEqual(result.frontmatter.name, 'Test')
    assert.strictEqual(result.frontmatter.value, 123)
    assert.strictEqual(result.body, 'Body content')
  })

  it('handles missing frontmatter', () => {
    const content = 'Just body content'
    const result = parseFrontmatter(content)
    assert.deepStrictEqual(result.frontmatter, {})
    assert.strictEqual(result.body, content)
  })

  it('parses arrays', () => {
    const content = `---\ntags:\n  - one\n  - two\n---\nBody`
    const result = parseFrontmatter(content)
    assert.deepStrictEqual(result.frontmatter.tags, ['one', 'two'])
  })

  it('parses booleans', () => {
    const content = `---\nflag: true\nother: false\n---\nBody`
    const result = parseFrontmatter(content)
    assert.strictEqual(result.frontmatter.flag, true)
    assert.strictEqual(result.frontmatter.other, false)
  })
})

describe('extractTriggers', () => {
  it('extracts description', () => {
    const fm = { description: 'Review code for bugs' }
    const triggers = extractTriggers(fm)
    assert.ok(triggers.some(t => t.type === 'description' && t.text.includes('Review code')))
  })

  it('extracts whenToUse array', () => {
    const fm = { whenToUse: ['review pr', 'check code'] }
    const triggers = extractTriggers(fm)
    assert.ok(triggers.some(t => t.type === 'whenToUse' && t.text === 'review pr'))
    assert.ok(triggers.some(t => t.type === 'whenToUse' && t.text === 'check code'))
  })

  it('extracts whenToUse string', () => {
    const fm = { whenToUse: 'review pull request' }
    const triggers = extractTriggers(fm)
    assert.ok(triggers.some(t => t.type === 'whenToUse' && t.text === 'review pull request'))
  })

  it('extracts keywords', () => {
    const fm = { keywords: ['review', 'bugs'] }
    const triggers = extractTriggers(fm)
    assert.ok(triggers.some(t => t.type === 'keyword' && t.text === 'review'))
  })

  it('extracts name as low-weight trigger', () => {
    const fm = { name: 'Code Reviewer' }
    const triggers = extractTriggers(fm)
    assert.ok(triggers.some(t => t.type === 'name' && t.text === 'Code Reviewer' && t.weight === 0.3))
  })
})