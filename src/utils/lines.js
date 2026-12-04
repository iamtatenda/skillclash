/**
 * Character-offset to line/column helpers.
 *
 * SARIF annotations and terminal output both need "which line is this on",
 * and matchAll only gives a character offset. Columns are 1-based, matching
 * the SARIF spec.
 */

/**
 * Build a sorted array of the offsets at which each line starts.
 * Cheap to reuse across many offsets from the same document.
 */
export function lineStarts(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') starts.push(i + 1)
  }
  return starts
}

/**
 * Resolve a character offset to { line, column } (both 1-based).
 * Pass a prebuilt `starts` array when resolving many offsets in one file.
 */
export function offsetToLine(text, offset, starts = lineStarts(text)) {
  if (offset < 0) return { line: 1, column: 1 }

  // Binary search for the last line start <= offset
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (starts[mid] <= offset) lo = mid
    else hi = mid - 1
  }

  return { line: lo + 1, column: offset - starts[lo] + 1 }
}

/**
 * The 1-based line number on which `needle` first appears, or null.
 */
export function findLineOf(text, needle) {
  if (!text || !needle) return null
  const index = text.indexOf(needle)
  if (index === -1) return null
  return offsetToLine(text, index).line
}

/**
 * Scan the frontmatter block of a document.
 *
 * Returns { keys: { name: { line, value } }, hasFrontmatter }.
 * Top-level keys map to their line; block-style arrays (`key:` followed by
 * indented `- item` lines) are collected into arrays so callers can inspect
 * the real values rather than a flattened guess.
 */
export function frontmatterKeys(text) {
  const keys = {}
  if (!text || !text.startsWith('---')) return { keys, hasFrontmatter: false }

  const raw = text.split(/\r?\n/)
  const close = raw.findIndex((l, i) => i > 0 && l.trim() === '---')
  if (close === -1) return { keys, hasFrontmatter: false }

  for (let i = 1; i < close; i++) {
    const line = raw[i]
    if (!line || line.trim().startsWith('#')) continue
    // Only top-level keys; indented lines belong to the key above them.
    if (/^\s/.test(line)) continue

    const colon = line.indexOf(':')
    if (colon <= 0) continue

    const key = line.slice(0, colon).trim()
    if (!key) continue
    const inline = line.slice(colon + 1).trim()

    if (inline) {
      if (!(key in keys)) keys[key] = { line: i + 1, value: scalar(inline) }
      continue
    }

    // Block form: collect following indented `- item` lines as an array.
    const items = []
    let j = i + 1
    while (j < close) {
      const next = raw[j]
      if (!next.trim()) { j++; continue }
      if (!/^\s/.test(next)) break
      const trimmed = next.trim()
      if (trimmed.startsWith('- ')) items.push(unquote(trimmed.slice(2).trim()))
      j++
    }

    if (!(key in keys)) {
      keys[key] = items.length ? { line: i + 1, value: items } : { line: i + 1, value: '' }
    }
  }

  return { keys, hasFrontmatter: true }
}

function unquote(value) {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1)
  }
  return value
}

function scalar(raw) {
  const value = unquote(raw)
  // Inline YAML flow array: [Read, Write] or ["*", "Bash"]
  if (value.startsWith('[') && value.endsWith(']')) {
    return value
      .slice(1, -1)
      .split(',')
      .map(s => unquote(s.trim()))
      .filter(Boolean)
  }
  if (value === 'true') return true
  if (value === 'false') return false
  if (/^-?\d+$/.test(value)) return parseInt(value, 10)
  if (/^-?\d+\.\d+$/.test(value)) return parseFloat(value)
  return value
}

/**
 * Line numbers (1-based) of every top-level frontmatter key.
 * Convenience wrapper over frontmatterKeys().
 */
export function frontmatterKeyLines(text) {
  const { keys } = frontmatterKeys(text)
  const lines = {}
  for (const [key, meta] of Object.entries(keys)) lines[key] = meta.line
  return lines
}

/**
 * The single line of `text` containing `offset`, trimmed.
 * Used as the SARIF context snippet so the annotation shows real source.
 */
export function lineText(text, offset) {
  const starts = lineStarts(text)
  const { line } = offsetToLine(text, offset, starts)
  const end = line < starts.length ? starts[line] - 1 : text.length
  const start = starts[line - 1]
  return text.slice(start, end).replace(/\r$/, '').trim()
}
