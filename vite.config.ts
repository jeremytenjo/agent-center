import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite'

import { resolveMainAppUrl } from './src/lib/mainAppUrl/mainAppUrl'
import { resolveServerRoot } from './src/server/resolveServerRoot/resolveServerRoot'
import type { TerminalRuntime } from './src/server/terminalPlugin/terminalRuntime'

const integrationDirectory = dirname(fileURLToPath(import.meta.url))

/**
 * MagicDNS names, for `tailscale serve` in front of the loopback server. IPs and
 * localhost pass Vite's host check already.
 */
const tailnetHosts = ['.ts.net']

async function projectPlugins(props: { mode: string }) {
  const [{ agentCenterApiPlugin }, { terminalPlugin }, { createWorkspaceRoots }] =
    await Promise.all([
      import('./src/server/agentCenterApi'),
      import('./src/server/terminalPlugin/terminalPlugin'),
      import('./src/server/workspaces/workspaceRoots'),
    ])
  const { root: repositoryRoot } = await resolveServerRoot({
    integrationDirectory,
    ...(process.env.AC_ROOT ? { configured: process.env.AC_ROOT } : {}),
  })
  const env = loadEnv(props.mode, repositoryRoot, '')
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
    api: agentCenterApiPlugin({
      root: repositoryRoot,
      mainAppUrl,
      workspaces: workspaceRoots,
      terminalLifecycle,
      schemasPackageDirectory: resolve(integrationDirectory, 'packages', 'schemas'),
    }),
    terminal: terminalPlugin({
      root: repositoryRoot,
      resolveWorkspaceRoot: (id) => workspaceRoots.resolveRoot(id),
      listWorkspaces: () => workspaceRoots.list(),
      lifecycle: terminalLifecycle,
    }),
  }
}

function desktopPreview(props: { mode: string }): Plugin {
  return {
    name: 'agent-center-desktop-preview',
    configurePreviewServer(server) {
      let starting: Promise<Connect.NextHandleFunction> | undefined
      const startApi = () =>
        projectPlugins({ mode: props.mode }).then(({ api, terminal }) => {
          terminal.attach(server.httpServer)
          let middleware: Connect.NextHandleFunction | undefined
          api.startPreview({
            server,
            mount: (handle) => {
              middleware = handle
            },
          })
          if (!middleware)
            throw new Error('Agent Center API did not register its middleware.')
          return middleware
        })
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
        if (pathname === '/.agent-center/renderer-ready') {
          response.writeHead(204).end()
          return
        }
        if (!pathname.startsWith('/api/')) {
          next()
          return
        }
        starting ??= startApi()
        void starting.then(
          (middleware) => {
            if (!response.destroyed) middleware(request, response, next)
          },
          () => {
            if (response.destroyed) return
            response.writeHead(503, { 'Content-Type': 'application/json' })
            response.end(
              JSON.stringify({ error: { message: 'The project API could not start.' } }),
            )
          },
        )
      })
    },
  }
}

export default defineConfig(async ({ mode, isPreview }) => {
  const build = { outDir: 'dist', sourcemap: true }
  const alias = { '@agent-center': resolve(integrationDirectory, 'src') }
  // The Project Wheel overlay: one page the desktop host loads from a file.
  if (mode === 'project-wheel')
    return {
      root: resolve(integrationDirectory, 'src/modules/projectWheel/ui'),
      base: './',
      publicDir: false as const,
      plugins: [react(), tailwindcss()],
      resolve: { alias },
      build: {
        outDir: resolve(integrationDirectory, 'desktop/.build/project-wheel'),
        emptyOutDir: true,
        rollupOptions: {
          input: resolve(
            integrationDirectory,
            'src/modules/projectWheel/ui/projectWheel.html',
          ),
        },
      },
    }
  // The phone app: a PWA the phone gateway serves over `tailscale serve`.
  if (mode === 'phone')
    return {
      root: resolve(integrationDirectory, 'src/modules/phoneAccess/ui'),
      base: '/',
      publicDir: resolve(integrationDirectory, 'src/modules/phoneAccess/ui/public'),
      plugins: [react(), tailwindcss()],
      resolve: { alias },
      build: {
        outDir: resolve(integrationDirectory, 'desktop/.build/phone'),
        emptyOutDir: true,
        rollupOptions: {
          input: resolve(integrationDirectory, 'src/modules/phoneAccess/ui/phone.html'),
        },
      },
    }
  if (mode === 'desktop-renderer')
    return {
      plugins: [react(), tailwindcss()],
      resolve: { alias },
      build: { outDir: 'desktop/.build/renderer', emptyOutDir: true },
    }
  const plugins =
    isPreview && process.env.AGENT_CENTER_DESKTOP === '1'
      ? [desktopPreview({ mode })]
      : await projectPlugins({ mode }).then(({ api, terminal }) =>
          isPreview ? [api, terminal] : [react(), tailwindcss(), api, terminal],
        )
  return {
    plugins,
    server: {
      ...(process.env.AGENT_CENTER_SOURCE === '1' &&
      process.env.AGENT_CENTER_PREVIEW_SOURCES === integrationDirectory
        ? {
            fs: {
              allow: [
                integrationDirectory,
                resolve(integrationDirectory, '../../node_modules'),
              ],
            },
          }
        : {}),
      host: '127.0.0.1',
      port: 5174,
      allowedHosts: tailnetHosts,
    },
    preview: {
      host: '127.0.0.1',
      port: 5174,
      allowedHosts: tailnetHosts,
    },
    resolve: { alias },
    build,
  }
})
