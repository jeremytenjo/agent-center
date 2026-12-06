import assert from 'node:assert/strict'
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  clearProjectConfigCache,
  findProjectConfigFiles,
  readProjectConfig,
  toProjectConfigView,
  updateProjectConfig,
} from '../src/core/repositories/projectConfig/projectConfig'
import { resolveFeaturesRoot } from '../src/core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'

const createRoot = async (): Promise<string> =>
  mkdtemp(join(tmpdir(), 'agent-center-project-config-'))

test('finds a config at the root or inside a vendored integration', async () => {
  const root = await createRoot()
  try {
    await mkdir(join(root, 'integrations', 'agent-center'), { recursive: true })
    await writeFile(
      join(root, 'integrations', 'agent-center', 'agent-center.config.ts'),
      `export default {\n  features: { path: 'product/features' },\n  preview: { script: 'web' },\n}\n`,
    )
    const found = await findProjectConfigFiles({ root })
    assert.deepEqual(
      found.files.map((file) => file.relativePath),
      ['integrations/agent-center/agent-center.config.ts'],
    )
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.source, 'config')
    assert.equal(result.file, 'integrations/agent-center/agent-center.config.ts')
    assert.equal(result.diagnostics.length, 0)
    assert.equal(result.config.features?.path, 'product/features')
    const resolved = await resolveFeaturesRoot({ root, refresh: true })
    assert.equal(resolved.featuresPath, 'product/features')
    assert.equal(resolved.featuresRoot, join(await realpath(root), 'product', 'features'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('writes preview.port without disturbing preview.command', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default {
  preview: {
    // Keep this comment when saving preview.port.
    command: 'npm',
    args: ['run', 'dev:nextjs', '--', '-p', '{port}'],
  },
}
`,
    )
    await updateProjectConfig({ root, patch: { preview: { port: 3010 } } })
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.config.preview?.port, 3010)
    assert.equal(result.config.preview?.command, 'npm')
    assert.deepEqual(result.config.preview?.args, [
      'run',
      'dev:nextjs',
      '--',
      '-p',
      '{port}',
    ])
    const source = await readFile(join(root, 'agent-center.config.ts'), 'utf8')
    assert.match(source, /port: 3010/)
    assert.match(source, /Keep this comment/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('updates preview command, workspaces, and env together', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { preview: { npmScript: 'dev' }, features: { path: 'features' } }\n`,
    )
    await updateProjectConfig({
      root,
      patch: {
        preview: {
          npmScript: null,
          command: 'npm',
          args: ['run', 'dev:nextjs', '--', '-p', '{port}'],
          port: 3005,
          env: { PUBLIC_URL: 'http://localhost:3005' },
        },
        workspaces: { agentWorktrees: true },
      },
    })
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.config.preview?.command, 'npm')
    assert.equal(result.config.preview?.npmScript, undefined)
    assert.equal(result.config.preview?.port, 3005)
    assert.deepEqual(result.config.preview?.env, { PUBLIC_URL: 'http://localhost:3005' })
    assert.equal(result.config.workspaces?.agentWorktrees, true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('updates preview and features while preserving advanced preview fields', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `import { defineAgentCenterConfig } from '@agent-center/schemas/define'
export default defineAgentCenterConfig({
  preview: { script: 'web', envFile: '.env.local', env: { APP_MODE: 'development' } },
  features: { path: 'features' },
  workspaces: { agentWorktrees: true },
})
`,
    )
    await updateProjectConfig({
      root,
      patch: { preview: { npmScript: 'dev' }, features: { path: 'docs/features' } },
    })
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.diagnostics.length, 0)
    assert.equal(result.config.preview?.npmScript, 'dev')
    assert.equal(result.config.preview?.script, undefined)
    assert.equal(result.config.preview?.envFile, '.env.local')
    assert.deepEqual(result.config.preview?.env, { APP_MODE: 'development' })
    assert.equal(result.config.features?.path, 'docs/features')
    assert.equal(result.config.workspaces?.agentWorktrees, true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('rejects config form saves while the config file has errors', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { preview: { command: 'npm' } }\n`,
    )
    await assert.rejects(
      updateProjectConfig({
        root,
        patch: { features: { path: 'features' } },
      }),
      /Fix the agent-center.config.ts errors/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('does not search generated folders or follow symlinked directories', async () => {
  const root = await createRoot()
  const outside = await createRoot()
  try {
    await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true })
    await writeFile(
      join(root, 'node_modules', 'pkg', 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    await writeFile(
      join(outside, 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    await symlink(outside, join(root, 'linked'))
    const found = await findProjectConfigFiles({ root })
    assert.deepEqual(found.files, [])
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

test('skips nested linked git worktrees but keeps nested submodules', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    const worktree = join(root, '.claude', 'worktrees', 'clever-shannon')
    await mkdir(worktree, { recursive: true })
    await writeFile(
      join(worktree, '.git'),
      `gitdir: ${join(root, '.git', 'worktrees', 'clever-shannon')}\n`,
    )
    await writeFile(
      join(worktree, 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.source, 'config')
    assert.deepEqual(result.diagnostics, [])

    const submodule = join(root, 'vendor', 'agent-center')
    await mkdir(submodule, { recursive: true })
    await writeFile(join(submodule, '.git'), `gitdir: ../../.git/modules/agent-center\n`)
    await writeFile(
      join(submodule, 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    const found = await findProjectConfigFiles({ root })
    assert.deepEqual(
      found.files.map((file) => file.relativePath),
      ['agent-center.config.ts', 'vendor/agent-center/agent-center.config.ts'],
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('rejects multiple config files and applies none', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    await mkdir(join(root, 'integrations', 'agent-center'), { recursive: true })
    await writeFile(
      join(root, 'integrations', 'agent-center', 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.source, 'default')
    assert.match(result.diagnostics[0]!.message, /more than one/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('loads declarative config data and rejects executable expressions', async () => {
  const root = await createRoot()
  try {
    const path = join(root, 'agent-center.config.ts')
    await writeFile(
      path,
      `import { defineAgentCenterConfig } from '@agent-center/schemas/define'
const featuresPath = 'docs/features'
export default defineAgentCenterConfig({
  preview: { script: 'web', envFile: '.env.local', env: { APP_MODE: 'development' } },
  features: { path: featuresPath },
  workspaces: { agentWorktrees: true },
})
`,
    )
    const valid = await readProjectConfig({ root, refresh: true })
    assert.equal(valid.diagnostics.length, 0)
    assert.equal(valid.config.features?.path, 'docs/features')
    assert.equal(valid.config.workspaces?.agentWorktrees, true)
    await writeFile(path, `export default { preview: { script: process.env.SCRIPT } }\n`)
    const invalid = await readProjectConfig({ root, refresh: true })
    assert.equal(invalid.source, 'config')
    assert.ok(invalid.diagnostics.some((diagnostic) => diagnostic.code === 'AC103'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('rejects invalid schemas and missing default exports', async () => {
  const root = await createRoot()
  try {
    const path = join(root, 'agent-center.config.ts')
    await writeFile(path, `export default { preview: { command: 'npm' } }\n`)
    const command = await readProjectConfig({ root, refresh: true })
    assert.ok(command.diagnostics.some((diagnostic) => diagnostic.code === 'AC105'))
    await writeFile(path, `export const value = 1\n`)
    const missing = await readProjectConfig({ root, refresh: true })
    assert.ok(missing.diagnostics.some((diagnostic) => diagnostic.code === 'AC103'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('ignores legacy JSON config files and warns about them', async () => {
  const root = await createRoot()
  try {
    await writeFile(join(root, '.agent-center.json'), '{"preview":{"script":"dev"}}')
    await writeFile(join(root, '.agent-center.local.json'), '{"preview":{}}')
    await mkdir(join(root, '.agent-center'), { recursive: true })
    await writeFile(
      join(root, '.agent-center', 'workspace-settings.json'),
      '{"agentWorktrees":true}',
    )
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.source, 'default')
    assert.equal(result.config.preview, undefined)
    assert.ok(result.warnings.some((warning) => warning.includes('.agent-center.json')))
    assert.ok(
      result.warnings.some((warning) => warning.includes('workspace-settings.json')),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('redacts inline environment values from the API view', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default {\n  preview: { env: { SECRET_VALUE: 'do-not-leak' } },\n}\n`,
    )
    const result = await readProjectConfig({ root, refresh: true })
    const view = toProjectConfigView({
      root,
      result,
      featuresPath: 'features',
      featuresExists: false,
      defaultPreviewPort: 8081,
    })
    assert.deepEqual(view.config.preview.envKeys, ['SECRET_VALUE'])
    assert.equal(view.configFile, join(root, 'agent-center.config.ts'))
    assert.equal(view.config.features.fullPath, join(root, 'features'))
    assert.equal(JSON.stringify(view).includes('do-not-leak'), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('validates the features path and keeps it inside the project', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { features: { path: '../outside' } }\n`,
    )
    await assert.rejects(
      () => resolveFeaturesRoot({ root, refresh: true }),
      /relative folder|inside the project/,
    )
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { features: { path: '.git/features' } }\n`,
    )
    await assert.rejects(
      () => resolveFeaturesRoot({ root, refresh: true }),
      /Do not store features under/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('refresh clears a cached empty discovery', async () => {
  const root = await createRoot()
  try {
    assert.equal((await readProjectConfig({ root })).source, 'default')
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    clearProjectConfigCache({ root })
    assert.equal((await readProjectConfig({ root })).source, 'config')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('ignores unrelated asset files when applying the discovery budget', async () => {
  const root = await createRoot()
  try {
    await Promise.all(
      Array.from({ length: 30 }, (_, index) =>
        writeFile(join(root, `asset-${index}.jpg`), ''),
      ),
    )
    await mkdir(join(root, 'integration'))
    await writeFile(
      join(root, 'integration', 'agent-center.config.ts'),
      `export default { preview: { npmScript: 'dev' } }`,
    )
    const found = await findProjectConfigFiles({ root, maxEntries: 2 })
    assert.deepEqual(found.diagnostics, [])
    assert.deepEqual(
      found.files.map((file) => file.relativePath),
      ['integration/agent-center.config.ts'],
    )
    const config = await readProjectConfig({ root })
    assert.equal(config.config.preview?.npmScript, 'dev')
    assert.equal(
      toProjectConfigView({
        root,
        result: config,
        featuresPath: 'features',
        featuresExists: false,
        defaultPreviewPort: 8081,
      }).config.preview.npmScript,
      'dev',
    )
    await mkdir(join(root, 'another'))
    const bounded = await findProjectConfigFiles({ root, maxEntries: 1 })
    assert.match(bounded.diagnostics[0]?.message ?? '', /Stopped looking/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('writes project.logoPath to the config file', async () => {
  const root = await createRoot()
  try {
    await writeFile(join(root, 'logo.png'), 'logo')
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    await updateProjectConfig({
      root,
      patch: { project: { logoPath: 'logo.png' } },
    })
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.diagnostics.length, 0)
    assert.equal(result.config.project?.logoPath, 'logo.png')
    const source = await readFile(join(root, 'agent-center.config.ts'), 'utf8')
    assert.match(source, /logoPath: ['"]logo\.png['"]/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('reads preview port from an imported app.config.js module', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'app.config.js'),
      `const appConfig = {
  nextjs: { port: 3003 },
  featureFlags: { email: { enabled: process.env.NODE_ENV === 'production' } },
}
export default appConfig
`,
    )
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `import { defineAgentCenterConfig } from '@agent-center/schemas/define'
import appConfig from './app.config'

export default defineAgentCenterConfig({
  preview: {
    port: appConfig.nextjs.port,
    command: 'npm',
    args: ['run', 'dev:nextjs', '--', '-p', '{port}'],
  },
})
`,
    )
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.diagnostics.length, 0)
    assert.equal(result.config.preview?.port, 3003)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('reads preview values from imported declarative config objects', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'app.config.ts'),
      `export default { nextjs: { port: 3003 } }\n`,
    )
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `import { defineAgentCenterConfig } from '@agent-center/schemas/define'
import appConfig from './app.config'

export default defineAgentCenterConfig({
  preview: {
    port: appConfig.nextjs.port,
    command: 'npm',
    args: ['run', 'dev:nextjs', '--', '-p', '{port}'],
  },
})
`,
    )
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.diagnostics.length, 0)
    assert.equal(result.config.preview?.port, 3003)
    assert.equal(result.config.preview?.command, 'npm')
    assert.deepEqual(result.config.preview?.args, [
      'run',
      'dev:nextjs',
      '--',
      '-p',
      '{port}',
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('accepts npmScript and rejects conflicting preview command options', async () => {
  const root = await createRoot()
  try {
    const path = join(root, 'agent-center.config.ts')
    await writeFile(path, `export default { preview: { npmScript: 'dev' } }`)
    assert.deepEqual((await readProjectConfig({ root, refresh: true })).diagnostics, [])
    for (const extra of ["script: 'web'", "command: 'npm', args: ['run', 'dev']"]) {
      await writeFile(path, `export default { preview: { npmScript: 'dev', ${extra} } }`)
      assert.match(
        (await readProjectConfig({ root, refresh: true })).diagnostics[0]?.message ?? '',
        /Set only one/,
      )
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('saving edits only the changed values and keeps comments and hand-written code', async () => {
  const root = await createRoot()
  const path = join(root, 'agent-center.config.ts')
  try {
    await writeFile(join(root, 'logo.png'), 'logo')
    const original = `import { defineAgentCenterConfig } from '@agent-center/schemas/define'

// Agent Center develops itself in Agent Center.
const host = '127.0.0.1'

export default defineAgentCenterConfig({
  preview: {
    // Vite serves the preview.
    command: 'npx',
    args: ['vite', '--host', host, '--port', '{port}'],
  },
  features: { path: 'features' }, // keep plans here
  workspaces: {
    agentWorktrees: true,
  },
})
`
    await writeFile(path, original)

    await updateProjectConfig({ root, patch: { project: { logoPath: 'logo.png' } } })
    let source = await readFile(path, 'utf8')
    assert.equal(
      source,
      original.replace(
        '    agentWorktrees: true,\n  },\n',
        '    agentWorktrees: true,\n  },\n  project: {\n    logoPath: "logo.png",\n  },\n',
      ),
    )

    // A port save leaves the command, its comment, and the shared constant alone.
    await updateProjectConfig({ root, patch: { preview: { port: 4173 } } })
    source = await readFile(path, 'utf8')
    assert.match(source, /\/\/ Agent Center develops itself in Agent Center\./)
    assert.match(source, /\/\/ Vite serves the preview\.\n    command: 'npx',/)
    assert.match(
      source,
      /args: \['vite', '--host', host, '--port', '\{port\}'\],\n    port: 4173,/,
    )
    assert.match(source, /features: \{ path: 'features' \}, \/\/ keep plans here/)

    // Switching to an npm script removes only the runner keys it replaces.
    await updateProjectConfig({ root, patch: { preview: { npmScript: 'dev' } } })
    source = await readFile(path, 'utf8')
    assert.doesNotMatch(source, /command:|args:|Vite serves/)
    assert.match(source, /port: 4173,\n    npmScript: "dev",/)
    assert.match(source, /const host = '127\.0\.0\.1'/)

    // Clearing the logo removes the now-empty project section and keeps the rest.
    await updateProjectConfig({ root, patch: { project: { logoPath: null } } })
    source = await readFile(path, 'utf8')
    assert.doesNotMatch(source, /project:|logoPath/)
    assert.match(
      source,
      /features: \{ path: 'features' \}, \/\/ keep plans here\n  workspaces: \{\n    agentWorktrees: true,\n  \},\n\}\)\n$/,
    )
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.diagnostics.length, 0)
    assert.deepEqual(result.config.preview, { port: 4173, npmScript: 'dev' })
    assert.equal(result.config.project, undefined)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
