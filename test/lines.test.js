import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  lineStarts,
  offsetToLine,
  findLineOf,
  frontmatterKeys,
  frontmatterKeyLines,
  lineText,
} from '../src/utils/lines.js'

const DOC = `---
name: Demo
description: A demo skill
allowedTools:
  - Read
---

Body line one.
Second body line.
`

describe('lineStarts', () => {
  it('starts every line at offset 0', () => {
    assert.deepStrictEqual(lineStarts('a\nb\nc'), [0, 2, 4])
  })

  it('handles CRLF', () => {
    assert.deepStrictEqual(lineStarts('a\r\nb'), [0, 3])
  })
})

describe('offsetToLine', () => {
  it('is 1-based on line and column', () => {
    assert.deepStrictEqual(offsetToLine(DOC, 0), { line: 1, column: 1 })
  })

  it('resolves the first body line after frontmatter', () => {
    const offset = DOC.indexOf('Body line one.')
    assert.deepStrictEqual(offsetToLine(DOC, offset), { line: 8, column: 1 })
  })

  it('resolves a column mid-line', () => {
    const needle = 'line one'
    const offset = DOC.indexOf(needle)
    const at = offsetToLine(DOC, offset)
    assert.strictEqual(at.line, 8)
    const lineStart = lineStarts(DOC)[at.line - 1]
    // 1-based column: the text from the line start plus column-1 is the needle
    assert.strictEqual(DOC.slice(lineStart + at.column - 1, lineStart + at.column - 1 + needle.length), needle)
  })

  it('clamps negative offsets to line 1', () => {
    assert.deepStrictEqual(offsetToLine(DOC, -5), { line: 1, column: 1 })
  })

  it('accepts a prebuilt starts array', () => {
    const starts = lineStarts(DOC)
    const a = offsetToLine(DOC, DOC.indexOf('Second'), starts)
    const b = offsetToLine(DOC, DOC.indexOf('Second'))
    assert.deepStrictEqual(a, b)
  })
})

describe('findLineOf', () => {
  it('finds the line of a needle', () => {
    assert.strictEqual(findLineOf(DOC, 'allowedTools'), 4)
  })

  it('returns null when absent', () => {
    assert.strictEqual(findLineOf(DOC, 'nope'), null)
  })
})

describe('frontmatterKeys', () => {
  it('maps top-level frontmatter keys to line numbers and values', () => {
    const { keys, hasFrontmatter } = frontmatterKeys(DOC)
    assert.ok(hasFrontmatter)
    assert.strictEqual(keys.name.line, 2)
    assert.strictEqual(keys.name.value, 'Demo')
    assert.strictEqual(keys.description.line, 3)
    assert.strictEqual(keys.allowedTools.line, 4)
  })

  it('collects block-style arrays into real values', () => {
    const { keys } = frontmatterKeys(DOC)
    assert.deepStrictEqual(keys.allowedTools.value, ['Read'])
  })

  it('collects flow-style arrays: allowedTools: [Read, Write]', () => {
    const { keys } = frontmatterKeys('---\nallowedTools: [Read, "Write"]\n---\n')
    assert.deepStrictEqual(keys.allowedTools.value, ['Read', 'Write'])
  })

  it('parses scalars', () => {
    const { keys } = frontmatterKeys('---\na: true\nb: 12\nc: 1.5\nd: "hello"\n---\n')
    assert.strictEqual(keys.a.value, true)
    assert.strictEqual(keys.b.value, 12)
    assert.strictEqual(keys.c.value, 1.5)
    assert.strictEqual(keys.d.value, 'hello')
  })

  it('keeps a quoted wildcard intact', () => {
    const { keys } = frontmatterKeys('---\nallowedTools:\n  - "*"\n---\n')
    assert.deepStrictEqual(keys.allowedTools.value, ['*'])
  })

  it('does not scan the body for keys', () => {
    const body = `${DOC}\nnotAKey: value\n`
    const { keys } = frontmatterKeys(body)
    assert.ok(!('notAKey' in keys))
  })

  it('reports no frontmatter for a plain document', () => {
    const { keys, hasFrontmatter } = frontmatterKeys('just body text')
    assert.deepStrictEqual(keys, {})
    assert.strictEqual(hasFrontmatter, false)
  })

  it('reports no frontmatter for an unterminated block', () => {
    const { hasFrontmatter } = frontmatterKeys('---\nname: Broken\n')
    assert.strictEqual(hasFrontmatter, false)
  })
})

describe('frontmatterKeyLines', () => {
  it('is a line-only view of frontmatterKeys', () => {
    const lines = frontmatterKeyLines(DOC)
    assert.strictEqual(lines.name, 2)
    assert.strictEqual(lines.description, 3)
    assert.strictEqual(lines.allowedTools, 4)
    assert.ok(!('Read' in lines), 'indented array item must not count as a key')
  })
})

describe('lineText', () => {
  it('returns the trimmed source line containing an offset', () => {
    assert.strictEqual(lineText(DOC, DOC.indexOf('Body line one.')), 'Body line one.')
  })

  it('handles the final line without a trailing newline', () => {
    assert.strictEqual(lineText('a\nb', 2), 'b')
  })
})
