import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'

import { listComposerFiles, listComposerSkills } from '../src/core/composer/composerItems'

import { createTempRepository } from './helpers/fixtures'

const exec = promisify(execFile)

test('lists composer skills and workspace files', async () => {
  const fixture = await createTempRepository()
  try {
    const skillDirectory = join(fixture.root, '.agents', 'skills', 'demo-skill')
    await mkdir(skillDirectory, { recursive: true })
    await writeFile(
      join(skillDirectory, 'SKILL.md'),
      '---\nname: demo-skill\ndescription: A demo skill for composer suggestions.\n---\n\n# Demo\n',
    )
    const skills = await listComposerSkills({ root: fixture.root })
    assert.deepEqual(skills, [
      { name: 'demo-skill', description: 'A demo skill for composer suggestions.' },
    ])
    await exec('git', ['init'], { cwd: fixture.root })
    await writeFile(join(fixture.root, 'composer-file.ts'), 'export const value = 1\n')
    const files = await listComposerFiles({ root: fixture.root, query: 'composer-file' })
    assert.deepEqual(files, [{ path: 'composer-file.ts' }])
  } finally {
    await fixture.cleanup()
  }
})
