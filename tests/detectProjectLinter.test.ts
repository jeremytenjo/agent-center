import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { detectProjectLinter } from '../src/server/fileEditing/detectProjectLinter/detectProjectLinter'
import { diagnoseProjectFile } from '../src/server/fileEditing/fileEditing'

test('detects eslint, biome, oxlint, and next lint from project scripts and configs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'detect-linter-'))
  try {
    assert.deepEqual(detectProjectLinter({ root }).linter, {
      name: 'oxlint',
      source: 'fallback',
    })

    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ scripts: { lint: 'next lint' } }),
    )
    assert.deepEqual(detectProjectLinter({ root }).linter, {
      name: 'eslint',
      source: 'script',
    })

    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ scripts: { lint: 'biome lint .' } }),
    )
    assert.deepEqual(detectProjectLinter({ root }).linter, {
      name: 'biome',
      source: 'script',
    })

    await writeFile(join(root, 'package.json'), JSON.stringify({}))
    await writeFile(join(root, 'eslint.config.mjs'), 'export default []\n')
    assert.equal(detectProjectLinter({ root }).linter.name, 'eslint')
    assert.equal(detectProjectLinter({ root }).linter.source, 'config')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('diagnoseProjectFile runs the project eslint CLI when configured', async () => {
  const root = await mkdtemp(join(tmpdir(), 'eslint-diag-'))
  try {
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({
        scripts: { lint: 'eslint .' },
        devDependencies: { eslint: '9.0.0' },
      }),
    )
    await writeFile(join(root, 'tsconfig.json'), JSON.stringify({ include: ['*.ts'] }))
    await writeFile(join(root, 'file.ts'), 'const value = 1\n')
    const eslintDir = join(root, 'node_modules', 'eslint')
    await mkdir(join(eslintDir, 'bin'), { recursive: true })
    await writeFile(
      join(eslintDir, 'package.json'),
      JSON.stringify({
        name: 'eslint',
        version: '9.0.0',
        bin: { eslint: 'bin/eslint.js' },
      }),
    )
    await writeFile(
      join(eslintDir, 'bin', 'eslint.js'),
      `#!/usr/bin/env node
process.stdout.write(JSON.stringify([{
  messages: [{
    line: 1,
    column: 7,
    endLine: 1,
    endColumn: 12,
    severity: 2,
    message: 'value is assigned a value but never used.',
    ruleId: 'no-unused-vars',
  }]
}]))
process.exit(1)
`,
    )
    const result = await diagnoseProjectFile({
      root,
      path: 'file.ts',
      text: 'const value = 1\n',
    })
    assert.equal(result.unavailable, false)
    assert.deepEqual(result.unavailableSources, [])
    assert.ok(
      result.diagnostics.some(
        (item) =>
          item.source === 'eslint: no-unused-vars' &&
          item.severity === 'error' &&
          item.from === 6 &&
          item.to === 11,
      ),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
