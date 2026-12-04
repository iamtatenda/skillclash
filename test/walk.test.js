import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { walkSkills, DEFAULT_SKILL_DIRS } from '../src/utils/walk.js'

const TMP = join(dirname(fileURLToPath(import.meta.url)), '.tmp-walk')

before(async () => {
  await rm(TMP, { recursive: true, force: true })
  await mkdir(join(TMP, '.claude/skills'), { recursive: true })
  await mkdir(join(TMP, 'extra'), { recursive: true })
  await writeFile(join(TMP, '.claude/skills/one.md'), '---\nname: One\n---\n\nBody.\n')
  await writeFile(join(TMP, 'extra/two.md'), '---\nname: Two\n---\n\nBody.\n')
  await writeFile(join(TMP, 'README.md'), 'not a skill\n')
})

after(async () => {
  await rm(TMP, { recursive: true, force: true })
})

describe('walkSkills', () => {
  it('finds skills in the default agent directories', async () => {
    const found = await walkSkills(TMP)
    assert.deepStrictEqual(relativePathsOf(found), ['.claude/skills/one.md'])
  })

  it('finds skills in custom directories', async () => {
    const found = await walkSkills(TMP, ['extra'])
    const paths = relativePathsOf(found)
    assert.ok(paths.includes('extra/two.md'), paths.join(', '))
  })

  it('produces a relative path when the root is relative', async () => {
    // `--root .` is the everyday invocation; slicing a relative root produced
    // absolute paths dressed up as relative ones.
    const found = await walkSkills('.', ['fixtures'])
    assert.ok(found.length > 0)
    for (const file of found) {
      assert.ok(file.relativePath.startsWith('fixtures'), file.relativePath)
      assert.ok(file.relativePath.split(/[\\/]/)[0] === 'fixtures', file.relativePath)
      assert.ok(file.path.endsWith(file.relativePath.replace(/\//g, '\\')), file.path)
    }
  })

  it('reports the same relativePath for a relative and an absolute root', async () => {
    const fromRelative = relativePathsOf(await walkSkills('.', ['fixtures']))
    const fromAbsolute = relativePathsOf(await walkSkills(resolve('.'), ['fixtures']))
    assert.deepStrictEqual(fromRelative, fromAbsolute)
  })

  it('reports each file once even when directories overlap', async () => {
    const found = await walkSkills(TMP, ['extra', 'extra'])
    assert.strictEqual(found.length, new Set(found.map(f => f.path)).size)
  })

  it('records the directory a skill lives in', async () => {
    const found = await walkSkills(TMP, ['extra'])
    const two = found.find(f => f.relativePath.replace(/\\/g, '/') === 'extra/two.md')
    assert.ok(two, found.map(f => f.relativePath).join(', '))
    assert.strictEqual(two.dir.replace(/\\/g, '/'), 'extra')
  })

  it('ignores markdown outside the skill directories', async () => {
    const found = await walkSkills(TMP, ['extra'])
    assert.ok(!found.some(f => f.relativePath === 'README.md'))
  })

  it('returns nothing for a root with no skill directories', async () => {
    assert.deepStrictEqual(await walkSkills(join(TMP, 'empty')), [])
  })

  it('exposes the default directories it searches', () => {
    assert.ok(DEFAULT_SKILL_DIRS.includes('.claude/skills'))
    assert.ok(DEFAULT_SKILL_DIRS.includes('skills'))
  })
})

// Walk paths use the platform separator; tests compare in slash form.
function relativePathsOf(files) {
  return files.map(f => f.relativePath.replace(/\\/g, '/')).sort()
}
