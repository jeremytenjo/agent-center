import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  detectProjectFormatter,
  resolveFormatterExecutable,
} from '../src/core/formatting/detectProjectFormatter'
import { formatAndSaveProjectFile } from '../src/server/fileEditing/fileEditing'
import { readProjectFile } from '../src/core/repositories/projectFiles/projectFiles'

async function createRoot(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'project-formatter-'))
}

async function writeJson(props: {
  root: string
  path: string
  value: unknown
}): Promise<void> {
  await mkdir(join(props.root, props.path, '..'), { recursive: true })
  await writeFile(join(props.root, props.path), JSON.stringify(props.value, null, 2))
}

test('detects the formatter and config path from a project script', async () => {
  const root = await createRoot()
  try {
    await writeJson({
      root,
      path: 'package.json',
      value: {
        scripts: {
          prettify: 'prettier --config integrations/prettier/.prettierrc.json --write .',
        },
      },
    })
    await writeJson({
      root,
      path: 'integrations/prettier/.prettierrc.json',
      value: { semi: false },
    })
    const { formatter } = detectProjectFormatter({ root })
    assert.equal(formatter.name, 'prettier')
    assert.equal(formatter.source, 'script')
    assert.equal(
      formatter.configPath,
      join(root, 'integrations/prettier/.prettierrc.json'),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('detects Biome, Prettier, and oxfmt configuration files', async () => {
  const root = await createRoot()
  try {
    await writeJson({ root, path: 'biome.json', value: {} })
    assert.equal(detectProjectFormatter({ root }).formatter.name, 'biome')
    await rm(join(root, 'biome.json'))
    await writeJson({ root, path: '.prettierrc.json', value: {} })
    assert.equal(detectProjectFormatter({ root }).formatter.name, 'prettier')
    await rm(join(root, '.prettierrc.json'))
    await writeJson({ root, path: '.oxfmtrc.json', value: {} })
    const { formatter } = detectProjectFormatter({ root })
    assert.equal(formatter.name, 'oxfmt')
    assert.equal(formatter.source, 'config')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('uses a formatter dependency and falls back to bundled oxfmt', async () => {
  const root = await createRoot()
  try {
    await writeJson({
      root,
      path: 'package.json',
      value: { devDependencies: { prettier: '^3.0.0' } },
    })
    assert.equal(detectProjectFormatter({ root }).formatter.name, 'prettier')
    await writeJson({ root, path: 'package.json', value: {} })
    const { formatter } = detectProjectFormatter({ root })
    assert.equal(formatter.name, 'oxfmt')
    assert.equal(formatter.source, 'fallback')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('formats with the project formatter and passes its configuration', async () => {
  const root = await createRoot()
  try {
    await writeJson({
      root,
      path: 'package.json',
      value: {
        scripts: {
          prettify: 'prettier --config config/prettier.json --write .',
        },
      },
    })
    await writeJson({ root, path: 'config/prettier.json', value: {} })
    await writeJson({
      root,
      path: 'node_modules/prettier/package.json',
      value: { name: 'prettier', bin: { prettier: 'bin/prettier.cjs' } },
    })
    await mkdir(join(root, 'node_modules/prettier/bin'), { recursive: true })
    await writeFile(
      join(root, 'node_modules/prettier/bin/prettier.cjs'),
      `
const fs = require('node:fs')
const path = require('node:path')
let text = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => { text += chunk })
process.stdin.on('end', () => {
  fs.writeFileSync(
    path.join(process.cwd(), 'formatter-args.json'),
    JSON.stringify(process.argv.slice(2)),
  )
  process.stdout.write(text.replace(/"/g, "'"))
})
`,
    )
    await writeFile(join(root, 'file.ts'), 'const value = 1\n')
    const initial = await readProjectFile({ root, path: 'file.ts' })
    const saved = await formatAndSaveProjectFile({
      root,
      path: 'file.ts',
      text: 'const value="text";',
      version: initial.version,
    })
    assert.equal(saved.text, "const value='text';")
    const args = JSON.parse(
      await readFile(join(root, 'formatter-args.json'), 'utf8'),
    ) as string[]
    assert.deepEqual(args, [
      '--stdin-filepath',
      'file.ts',
      '--config',
      join(root, 'config/prettier.json'),
    ])
    const executable = resolveFormatterExecutable({ root, name: 'prettier' })
    assert.equal(executable?.kind, 'node')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('config saves follow the project formatter and leave projects without one alone', async () => {
  const { updateProjectConfig } =
    await import('../src/core/repositories/projectConfig/projectConfig')
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    await writeJson({ root, path: 'package.json', value: {} })
    await updateProjectConfig({ root, patch: { preview: { npmScript: 'dev' } } })
    const unformatted = await readFile(join(root, 'agent-center.config.ts'), 'utf8')
    assert.match(unformatted, /npmScript: "dev",/)

    await writeJson({
      root,
      path: 'package.json',
      value: { scripts: { format: 'oxfmt --write .' } },
    })
    await writeJson({
      root,
      path: '.oxfmtrc.json',
      value: { singleQuote: true, semi: false },
    })
    await updateProjectConfig({ root, patch: { preview: { npmScript: 'web' } } })
    const formatted = await readFile(join(root, 'agent-center.config.ts'), 'utf8')
    assert.match(formatted, /npmScript: 'web',/)
    assert.match(formatted, /features: \{ path: 'features' \}/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
