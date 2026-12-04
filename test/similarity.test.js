import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { tokenize, buildVocabulary, tfidfVector, cosineSimilarity, findCollisions, prepareSkillForSimilarity } from '../src/utils/similarity.js'

describe('tokenize', () => {
  it('splits and lowercases', () => {
    const tokens = tokenize('Hello World')
    assert.deepStrictEqual(tokens, ['hello', 'world'])
  })

  it('removes stop words', () => {
    const tokens = tokenize('the quick brown fox')
    assert.ok(!tokens.includes('the'))
    assert.ok(tokens.includes('quick'))
    assert.ok(tokens.includes('brown'))
    assert.ok(tokens.includes('fox'))
  })

  it('handles punctuation', () => {
    const tokens = tokenize('review, pull-request!')
    assert.ok(tokens.includes('review'))
    assert.ok(tokens.includes('pull-request'))
  })
})

describe('buildVocabulary', () => {
  it('counts document frequencies', () => {
    const { vocab, docCount } = buildVocabulary(['hello world', 'hello there'])
    assert.strictEqual(docCount, 2)
    assert.strictEqual(vocab.get('hello'), 2)
    assert.strictEqual(vocab.get('world'), 1)
    assert.strictEqual(vocab.get('there'), 1)
  })
})

describe('cosineSimilarity', () => {
  it('returns 1 for identical vectors', () => {
    const vec = new Map([['a', 1], ['b', 2]])
    assert.ok(Math.abs(cosineSimilarity(vec, vec) - 1) < 0.001)
  })

  it('returns 0 for orthogonal vectors', () => {
    const vecA = new Map([['a', 1]])
    const vecB = new Map([['b', 1]])
    assert.strictEqual(cosineSimilarity(vecA, vecB), 0)
  })

  it('returns reasonable similarity', () => {
    const vecA = new Map([['a', 1], ['b', 1]])
    const vecB = new Map([['a', 1], ['c', 1]])
    const sim = cosineSimilarity(vecA, vecB)
    assert.ok(sim > 0 && sim < 1)
  })
})

describe('findCollisions', () => {
  it('detects similar skills', () => {
    const skills = [
      { triggerText: 'review pull request for bugs' },
      { triggerText: 'check pull request for bugs' },
      { triggerText: 'write documentation' },
    ]
    const collisions = findCollisions(skills, 0.3)
    assert.strictEqual(collisions.length, 1)
    assert.ok(collisions[0].similarity > 0.5)
  })

  it('returns empty for no collisions', () => {
    const skills = [
      { triggerText: 'review code' },
      { triggerText: 'write docs' },
    ]
    const collisions = findCollisions(skills, 0.5)
    assert.strictEqual(collisions.length, 0)
  })
})

describe('prepareSkillForSimilarity', () => {
  it('weights triggers by importance', () => {
    const skill = {
      triggers: [
        { text: 'review pr', weight: 1.0, type: 'description' },
        { text: 'check code', weight: 0.5, type: 'whenToUse' },
      ],
    }
    const prepared = prepareSkillForSimilarity(skill)
    assert.ok(prepared.triggerText.includes('review pr'))
    assert.ok(prepared.triggerText.includes('check code'))
  })
})