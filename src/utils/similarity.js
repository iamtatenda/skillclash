/**
 * TF-IDF and similarity utilities for routing collision detection
 * Zero-dependency implementation
 */

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from',
  'has', 'he', 'in', 'is', 'it', 'its', 'of', 'on', 'that', 'the',
  'to', 'was', 'were', 'will', 'with', 'when', 'use', 'using', 'used',
  'this', 'that', 'these', 'those', 'or', 'if', 'then', 'else',
  'skill', 'agent', 'claude', 'code', 'tool', 'tools', 'run', 'execute',
])

/**
 * Tokenize text into words
 */
export function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 1 && !STOP_WORDS.has(w))
}

/**
 * Build vocabulary from documents
 */
export function buildVocabulary(documents) {
  const vocab = new Map()
  let docCount = 0

  for (const doc of documents) {
    const tokens = new Set(tokenize(doc))
    for (const token of tokens) {
      vocab.set(token, (vocab.get(token) || 0) + 1)
    }
    docCount++
  }

  return { vocab, docCount }
}

/**
 * Compute TF-IDF vector for a document
 */
export function tfidfVector(text, vocab, docCount) {
  const tokens = tokenize(text)
  const tf = new Map()
  for (const token of tokens) {
    tf.set(token, (tf.get(token) || 0) + 1)
  }

  const vector = new Map()
  for (const [token, count] of tf) {
    if (vocab.has(token)) {
      // Smoothed IDF (sklearn-style) so tokens common to many docs keep nonzero weight
      const idf = Math.log((1 + docCount) / (1 + vocab.get(token))) + 1
      vector.set(token, (count / tokens.length) * idf)
    }
  }
  return vector
}

/**
 * Cosine similarity between two TF-IDF vectors
 */
export function cosineSimilarity(vecA, vecB) {
  let dot = 0
  let normA = 0
  let normB = 0

  const allKeys = new Set([...vecA.keys(), ...vecB.keys()])
  for (const key of allKeys) {
    const a = vecA.get(key) || 0
    const b = vecB.get(key) || 0
    dot += a * b
    normA += a * a
    normB += b * b
  }

  if (normA === 0 || normB === 0) return 0
  return dot / (Math.sqrt(normA) * Math.sqrt(normB))
}

/**
 * BM25 similarity (simplified)
 */
export function bm25Score(query, doc, vocab, docCount, k1 = 1.5, b = 0.75) {
  const queryTokens = tokenize(query)
  const docTokens = tokenize(doc)
  const docLen = docTokens.length
  const avgDocLen = docCount > 0 ? docCount : 1 // approximation

  let score = 0
  const docFreq = new Map()
  for (const t of docTokens) {
    docFreq.set(t, (docFreq.get(t) || 0) + 1)
  }

  for (const qToken of queryTokens) {
    if (!vocab.has(qToken)) continue
    const idf = Math.log((docCount - vocab.get(qToken) + 0.5) / (vocab.get(qToken) + 0.5) + 1)
    const tf = docFreq.get(qToken) || 0
    const numerator = tf * (k1 + 1)
    const denominator = tf + k1 * (1 - b + b * docLen / avgDocLen)
    score += idf * (numerator / denominator)
  }
  return score
}

/**
 * Compute all-pairs similarity for collision detection
 */
export function findCollisions(skills, threshold = 0.35) {
  const texts = skills.map(s => s.triggerText)
  const { vocab, docCount } = buildVocabulary(texts)
  const vectors = texts.map(t => tfidfVector(t, vocab, docCount))

  const collisions = []

  for (let i = 0; i < skills.length; i++) {
    for (let j = i + 1; j < skills.length; j++) {
      const sim = cosineSimilarity(vectors[i], vectors[j])
      if (sim >= threshold) {
        collisions.push({
          skillA: skills[i],
          skillB: skills[j],
          similarity: sim,
          threshold,
        })
      }
    }
  }

  return collisions.sort((a, b) => b.similarity - a.similarity)
}

/**
 * Prepare skill for similarity comparison
 */
export function prepareSkillForSimilarity(skill) {
  const triggers = skill.triggers || []
  // Weight triggers by their importance
  const weightedText = triggers
    .map(t => t.text.repeat(Math.max(1, Math.round(t.weight * 3))))
    .join(' ')

  return {
    ...skill,
    triggerText: weightedText,
    triggers,
  }
}