import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

import { resolveMainAppUrl } from './src/lib/mainAppUrl/mainAppUrl'
import { agentCenterApiPlugin } from './src/server/agentCenterApi'
import { resolveServerRoot } from './src/server/resolveServerRoot/resolveServerRoot'
import { terminalPlugin } from './src/server/terminalPlugin/terminalPlugin'
import type { TerminalRuntime } from './src/server/terminalPlugin/terminalRuntime'
import { createWorkspaceRoots } from './src/server/workspaces/workspaceRoots'

const integrationDirectory = dirname(fileURLToPath(import.meta.url))

export default defineConfig(async ({ mode }) => {
  const { root: repositoryRoot } = await resolveServerRoot({
    integrationDirectory,
    ...(process.env.AC_ROOT ? { configured: process.env.AC_ROOT } : {}),
  })
  const env = loadEnv(mode, repositoryRoot, '')
  let dependencies: Record<string, unknown> | undefined
  try {
    const manifest = JSON.parse(
      await readFile(resolve(repositoryRoot, 'package.json'), 'utf8'),
    )
    dependencies = { ...manifest.devDependencies, ...manifest.dependencies }
  } catch {
    // Projects without a package manifest retain the configured default.
  }
  const mainAppUrl = resolveMainAppUrl({
    configured: env.VITE_APP_URL ?? process.env.VITE_APP_URL,
    dependencies,
  }).url
  const workspaceRoots = createWorkspaceRoots({ root: repositoryRoot })
  const terminalLifecycle: TerminalRuntime = {}
  return {
    plugins: [
      react(),
      tailwindcss(),
      agentCenterApiPlugin({
        root: repositoryRoot,
        mainAppUrl,
        workspaces: workspaceRoots,
        terminalLifecycle,
        schemasPackageDirectory: resolve(integrationDirectory, 'packages', 'schemas'),
      }),
      terminalPlugin({
        root: repositoryRoot,
        resolveWorkspaceRoot: (id) => workspaceRoots.resolveRoot(id),
        listWorkspaces: () => workspaceRoots.list(),
        lifecycle: terminalLifecycle,
      }),
    ],
    server: {
      host: '127.0.0.1',
      port: 5174,
    },
    preview: {
      host: '127.0.0.1',
      port: 5174,
    },
    resolve: {
      alias: {
        '@agent-center': resolve(integrationDirectory, 'src'),
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: true,
    },
  }
})
