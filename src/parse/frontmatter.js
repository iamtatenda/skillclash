/**
 * Parse YAML frontmatter from SKILL.md content
 * Returns { frontmatter: object, body: string, raw: string }
 */
export function parseFrontmatter(content) {
  const frontmatterRegex = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/
  const match = content.match(frontmatterRegex)

  if (!match) {
    return {
      frontmatter: {},
      body: content,
      raw: content,
    }
  }

  const yamlContent = match[1]
  const body = match[2]

  const frontmatter = parseYaml(yamlContent)

  return { frontmatter, body, raw: content }
}

/**
 * Minimal YAML parser for frontmatter (handles common cases)
 */
function parseYaml(yaml) {
  const result = {}
  const lines = yaml.split('\n')
  let currentKey = null
  let currentValue = null
  let inArray = false
  let arrayKey = null
  let arrayItems = []

  for (const rawLine of lines) {
    const line = rawLine.replace(/\r$/, '')
    if (!line.trim() || line.trim().startsWith('#')) continue

    const indent = line.match(/^(\s*)/)[1].length
    const trimmed = line.trim()

    // Array item
    if (trimmed.startsWith('- ')) {
      if (!inArray) {
        inArray = true
        arrayKey = currentKey
        arrayItems = []
      }
      let val = trimmed.slice(2).trim()
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1)
      }
      arrayItems.push(val)
      result[arrayKey] = arrayItems
      continue
    } else if (inArray) {
      inArray = false
      arrayKey = null
      arrayItems = []
    }

    // Key: value
    const colonIndex = trimmed.indexOf(':')
    if (colonIndex > 0) {
      const key = trimmed.slice(0, colonIndex).trim()
      let value = trimmed.slice(colonIndex + 1).trim()

      // Remove quotes
      if ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1)
      }

      // Boolean
      if (value === 'true') value = true
      else if (value === 'false') value = false
      // Number
      else if (/^\d+$/.test(value)) value = parseInt(value, 10)
      else if (/^\d+\.\d+$/.test(value)) value = parseFloat(value)

      result[key] = value
      currentKey = key
      currentValue = value
    }
  }

  return result
}

/**
 * Extract all trigger phrases from skill frontmatter
 */
export function extractTriggers(frontmatter) {
  const triggers = []

  // description field - primary trigger source
  if (frontmatter.description && typeof frontmatter.description === 'string') {
    triggers.push({
      type: 'description',
      text: frontmatter.description,
      weight: 1.0,
    })
  }

  // whenToUse / when_to_use - explicit trigger phrases
  const whenToUse = frontmatter.whenToUse || frontmatter.when_to_use
  if (whenToUse) {
    if (Array.isArray(whenToUse)) {
      whenToUse.forEach((phrase, i) => {
        triggers.push({ type: 'whenToUse', text: phrase, weight: 0.9 - i * 0.1 })
      })
    } else if (typeof whenToUse === 'string') {
      triggers.push({ type: 'whenToUse', text: whenToUse, weight: 0.9 })
    }
  }

  // keywords / tags
  const keywords = frontmatter.keywords || frontmatter.tags
  if (keywords) {
    if (Array.isArray(keywords)) {
      keywords.forEach((kw, i) => {
        triggers.push({ type: 'keyword', text: kw, weight: 0.7 - i * 0.05 })
      })
    } else if (typeof keywords === 'string') {
      triggers.push({ type: 'keyword', text: keywords, weight: 0.7 })
    }
  }

  // name / title as low-weight trigger
  const name = frontmatter.name || frontmatter.title
  if (name && typeof name === 'string') {
    triggers.push({ type: 'name', text: name, weight: 0.3 })
  }

  return triggers
}