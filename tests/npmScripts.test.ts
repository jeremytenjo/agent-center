import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { readNpmScripts } from '../src/core/repositories/npmScripts/npmScripts'

test('reads, filters, and sorts package.json scripts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-npm-scripts-'))
  try {
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({
        name: 'example',
        scripts: {
          test: 'node --test',
          build: 'vite build',
          invalid: 42,
        },
      }),
    )
    assert.deepEqual(await readNpmScripts({ root }), {
      hasPackageJson: true,
      scripts: [
        { name: 'build', command: 'vite build' },
        { name: 'test', command: 'node --test' },
      ],
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('returns no scripts for a missing, invalid, or scriptless package.json', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-npm-scripts-'))
  try {
    assert.deepEqual(await readNpmScripts({ root }), {
      hasPackageJson: false,
      scripts: [],
    })
    await writeFile(join(root, 'package.json'), '{')
    assert.deepEqual(await readNpmScripts({ root }), {
      hasPackageJson: true,
      scripts: [],
    })
    await writeFile(join(root, 'package.json'), JSON.stringify({ scripts: [] }))
    assert.deepEqual(await readNpmScripts({ root }), {
      hasPackageJson: true,
      scripts: [],
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
