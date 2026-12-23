import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import { agentCenterApiPlugin } from '../src/server/agentCenterApi'
import { mkdtemp, mkdir, rm, symlink, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readProjectFile } from '../src/core/repositories/projectFiles/projectFiles'
import {
  diagnoseProjectFile,
  formatAndSaveProjectFile,
} from '../src/server/fileEditing/fileEditing'
import {
  findProjectCodeActions,
  organizeProjectImports,
} from '../src/server/fileEditing/projectTypeScriptService/projectTypeScriptService'
import {
  findProjectCompletions,
  findProjectDefinition,
} from '../src/server/fileEditing/projectTypeScriptService/typeScriptQueries/typeScriptQueries'

test('definition lookup resolves imports and unsaved edits within the workspace', async () => {
  const root = await mkdtemp(join(tmpdir(), 'file-definition-'))
  const outside = await mkdtemp(join(tmpdir(), 'file-definition-outside-'))
  try {
    await mkdir(join(root, 'src'))
    await writeFile(
      join(root, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] } },
        include: ['src/*.ts'],
      }),
    )
    await writeFile(
      join(root, 'src', 'library.ts'),
      'export function helper() { return 1 }\n',
    )
    await writeFile(join(root, 'src', 'entry.ts'), 'export {}\n')
    const text = "import { helper } from '@/library'\nhelper()\n"
    assert.deepEqual(
      await findProjectDefinition({
        root,
        path: 'src/entry.ts',
        text,
        position: text.lastIndexOf('helper') + 1,
      }),
      {
        definition: { path: 'src/library.ts', line: 1, column: 17 },
      },
    )
    const local = 'const value = 1\nvalue\n'
    assert.deepEqual(
      await findProjectDefinition({
        root,
        path: 'src/entry.ts',
        text: local,
        position: local.lastIndexOf('value') + 1,
      }),
      {
        definition: { path: 'src/entry.ts', line: 1, column: 7 },
      },
    )
    await writeFile(join(outside, 'secret.ts'), 'export const secret = 1\n')
    await symlink(join(outside, 'secret.ts'), join(root, 'src', 'secret.ts'))
    const unsafe = "import { secret } from './secret'\nsecret\n"
    assert.equal(
      (
        await findProjectDefinition({
          root,
          path: 'src/entry.ts',
          text: unsafe,
          position: unsafe.lastIndexOf('secret') + 1,
        })
      ).definition?.path,
      'src/entry.ts',
    )
    await assert.rejects(
      findProjectDefinition({ root, path: '../secret.ts', text: unsafe, position: 0 }),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

test('format on save respects project configuration and protects external changes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'file-edit-'))
  try {
    await writeFile(
      join(root, '.oxfmtrc.json'),
      JSON.stringify({ singleQuote: true, semi: false }),
    )
    await writeFile(join(root, 'file.ts'), 'const value = 1\n')
    const initial = await readProjectFile({ root, path: 'file.ts' })
    const saved = await formatAndSaveProjectFile({
      root,
      path: 'file.ts',
      text: 'const value="text";',
      version: initial.version,
    })
    assert.equal(saved.text, "const value = 'text'\n")
    assert.equal(await readFile(join(root, 'file.ts'), 'utf8'), saved.text)
    await writeFile(join(root, 'file.ts'), 'external change')
    await assert.rejects(
      formatAndSaveProjectFile({
        root,
        path: 'file.ts',
        text: 'const a=1',
        version: saved.version,
      }),
      /changed on disk/,
    )
    assert.equal(await readFile(join(root, 'file.ts'), 'utf8'), 'external change')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('completion resolves imported module members for unsaved editor text', async () => {
  const root = await mkdtemp(join(tmpdir(), 'file-completion-'))
  try {
    await writeFile(
      join(root, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: { strict: true, noEmit: true, allowJs: true },
        include: ['*.ts'],
      }),
    )
    await writeFile(
      join(root, 'app.config.ts'),
      'export default { port: 3003, host: "127.0.0.1" }\n',
    )
    await writeFile(join(root, 'agent-center.config.ts'), 'export {}\n')
    const text =
      "import appConfig from './app.config'\nexport const preview = { port: appConfig."
    const result = await findProjectCompletions({
      root,
      path: 'agent-center.config.ts',
      text,
      position: text.length,
    })
    assert.ok(result)
    assert.ok(
      result!.options.some(
        (option) => option.label === 'port' && option.type === 'property',
      ),
    )
    assert.ok(
      result!.options.some(
        (option) => option.label === 'host' && option.type === 'property',
      ),
    )

    const prefixText =
      "import appConfig from './app.config'\nconst myLocalHelper = () => 1\nmyLoc"
    const prefixResult = await findProjectCompletions({
      root,
      path: 'agent-center.config.ts',
      text: prefixText,
      position: prefixText.length,
    })
    assert.ok(prefixResult)
    assert.equal(prefixResult!.from, prefixText.length - 'myLoc'.length)
    assert.equal(prefixResult!.to, prefixText.length)
    assert.ok(
      prefixResult!.options.some(
        (option) => option.label === 'myLocalHelper' && option.type === 'constant',
      ),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('organizeProjectImports removes unused imports and findProjectCodeActions uses descriptions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'file-ts-actions-'))
  try {
    await writeFile(
      join(root, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: { strict: true, noEmit: true },
        include: ['*.ts'],
      }),
    )
    await writeFile(join(root, 'a.ts'), 'export const alpha = 1\nexport const beta = 2\n')
    await writeFile(join(root, 'b.ts'), 'export {}\n')
    const unorganized = "import { beta, alpha } from './a'\nexport const out = alpha\n"
    const organized = await organizeProjectImports({
      root,
      path: 'b.ts',
      text: unorganized,
    })
    assert.ok(organized)
    assert.equal(organized!.text.includes('beta'), false)
    assert.equal(organized!.text.includes('alpha'), true)

    const missingImport = 'export const out = alpha\n'
    const actions = await findProjectCodeActions({
      root,
      path: 'b.ts',
      text: missingImport,
      position: missingImport.indexOf('alpha') + 1,
    })
    assert.ok(
      actions.some(
        (action) =>
          /import/i.test(action.title) &&
          action.edits.some((edit) => edit.insert.includes('alpha')),
      ),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('reports TypeScript errors for unsaved editor text', async () => {
  const root = await mkdtemp(join(tmpdir(), 'file-diag-'))
  try {
    await writeFile(
      join(root, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: { strict: true, noEmit: true },
        include: ['*.ts'],
      }),
    )
    await writeFile(join(root, 'file.ts'), 'const value: number = 1\n')
    const result = await diagnoseProjectFile({
      root,
      path: 'file.ts',
      text: "const value: number = 'wrong'\n",
    })
    assert.equal(result.unavailable, false)
    assert.ok(
      result.diagnostics.some(
        (item) => item.source === 'TypeScript' && item.message.includes('not assignable'),
      ),
    )
    const lint = await diagnoseProjectFile({
      root,
      path: 'file.ts',
      text: 'const unused = 1\n',
    })
    assert.equal(lint.unavailable, false)
    assert.ok(
      lint.diagnostics.some(
        (item) => item.source.startsWith('oxlint') && item.message.includes('unused'),
      ),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('format on save supports the requested file types', async () => {
  const root = await mkdtemp(join(tmpdir(), 'file-formats-'))
  try {
    await writeFile(join(root, '.oxfmtrc.json'), JSON.stringify({ semi: false }))
    const fixtures = [
      { path: 'x.ts', input: 'const x:number=1;', expected: 'const x: number = 1\n' },
      { path: 'x.js', input: 'const x=1;', expected: 'const x = 1\n' },
      {
        path: 'x.cjs',
        input: 'module.exports={x:1};',
        expected: 'module.exports = { x: 1 }\n',
      },
      { path: 'x.mjs', input: 'export const x=1;', expected: 'export const x = 1\n' },
      { path: 'x.toml', input: '[section]\nx=1\n', expected: '[section]\nx = 1\n' },
      { path: 'x.json', input: '{"x":1}', expected: '{ "x": 1 }\n' },
      { path: 'x.md', input: '# Title\n\n-   item\n', expected: '# Title\n\n- item\n' },
      {
        path: 'x.mdx',
        input: '# Title\n\n<Thing value={1}/>\n',
        expected: '# Title\n\n<Thing value={1} />\n',
      },
    ]
    await Promise.all(
      fixtures.map(async (fixture) => {
        await writeFile(join(root, fixture.path), fixture.input)
        const initial = await readProjectFile({ root, path: fixture.path })
        const saved = await formatAndSaveProjectFile({
          root,
          path: fixture.path,
          text: fixture.input,
          version: initial.version,
        })
        assert.equal(saved.text, fixture.expected, fixture.path)
        assert.equal(await readFile(join(root, fixture.path), 'utf8'), fixture.expected)
      }),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('editor save API returns and writes formatted text and preserves files on format failure', async () => {
  const root = await mkdtemp(join(tmpdir(), 'editor-save-api-'))
  await writeFile(
    join(root, '.oxfmtrc.json'),
    JSON.stringify({ singleQuote: true, semi: false }),
  )
  await writeFile(join(root, 'file.ts'), 'const value = 1\n')
  const server = await createServer({
    configFile: false,
    root,
    plugins: [agentCenterApiPlugin({ root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  try {
    await server.listen()
    const address = server.httpServer!.address()
    assert.ok(address && typeof address !== 'string')
    const endpoint = `http://127.0.0.1:${address.port}/api/project/file`
    const initial = await readProjectFile({ root, path: 'file.ts' })
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        path: 'file.ts',
        text: 'const value="hello";',
        version: initial.version,
      }),
    })
    assert.equal(response.status, 200)
    const saved = (await response.json()) as { text: string; version: string }
    assert.equal(saved.text, "const value = 'hello'\n")
    assert.equal(await readFile(join(root, 'file.ts'), 'utf8'), saved.text)
    const invalid = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'file.ts', text: 'const =', version: saved.version }),
    })
    assert.equal(invalid.ok, false)
    assert.equal(await readFile(join(root, 'file.ts'), 'utf8'), saved.text)
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})
