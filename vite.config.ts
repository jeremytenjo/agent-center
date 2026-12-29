import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { brotliCompress, constants as zlibConstants, gzip } from 'node:zlib'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite'

import { resolveMainAppUrl } from './src/utils/navigation/mainAppUrl/mainAppUrl'
import {
  phonePrecacheFiles,
  type PrecacheBundleFile,
} from './src/modules/phoneAccess/core/phonePrecache/phonePrecache'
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

const phonePublicDirectory = resolve(
  integrationDirectory,
  'src/modules/phoneAccess/ui/public',
)

/**
 * Makes the phone build installable: the web app manifest, the service worker
 * and the Home Screen icons, and the page settings a standalone PWA needs.
 */
function phonePwa(): Plugin {
  return {
    name: 'agent-center-phone-pwa',
    transformIndexHtml(html) {
      return html
        .replace(
          /<meta\s+name="viewport"[^>]*>/,
          '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content" />',
        )
        .replace(
          '</head>',
          [
            '<meta name="apple-mobile-web-app-capable" content="yes" />',
            '<meta name="mobile-web-app-capable" content="yes" />',
            '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
            '<meta name="apple-mobile-web-app-title" content="Agent Center" />',
            '<link rel="manifest" href="/manifest.webmanifest" />',
            '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
            '</head>',
          ].join('\n'),
        )
    },
    async generateBundle(_options, bundle) {
      const files = await readdir(phonePublicDirectory)
      const precache = phonePrecacheFiles(
        bundle as unknown as Record<string, PrecacheBundleFile>,
      )
      const buildId = createHash('sha256')
        .update(Object.keys(bundle).sort().join('\n'))
        .digest('hex')
        .slice(0, 16)
      for (const fileName of files) {
        const file = resolve(phonePublicDirectory, fileName)
        this.addWatchFile(file)
        const source = await readFile(file)
        this.emitFile({
          type: 'asset',
          fileName,
          source:
            fileName === 'sw.js'
              ? source
                  .toString()
                  .replace('__BUILD_ID__', buildId)
                  .replace('/* PRECACHE */ []', JSON.stringify(precache))
              : source,
        })
      }
    },
    // The gateway sends these to phones that accept them (`servePhoneStatic`).
    async writeBundle(options, bundle) {
      const directory = options.dir ?? ''
      await Promise.all(
        Object.keys(bundle)
          .filter((fileName) =>
            /^assets\/.*\.(?:js|mjs|css|svg|json|wasm)$/.test(fileName),
          )
          .map(async (fileName) => {
            const source = await readFile(resolve(directory, fileName))
            if (source.length < 1024) return
            const [br, gz] = await Promise.all([
              compressBrotli(source, {
                params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 9 },
              }),
              compressGzip(source, { level: 9 }),
            ])
            await Promise.all([
              writeFile(resolve(directory, `${fileName}.br`), br),
              writeFile(resolve(directory, `${fileName}.gz`), gz),
            ])
          }),
      )
    },
  }
}

const compressBrotli = promisify(brotliCompress)
const compressGzip = promisify(gzip)

export default defineConfig(async ({ mode, isPreview }) => {
  const build = { outDir: 'dist', sourcemap: true }
  // The Project Wheel overlay: one page the desktop host loads from a file.
  if (mode === 'project-wheel')
    return {
      root: resolve(integrationDirectory, 'src/modules/projectWheel/ui'),
      base: './',
      publicDir: false as const,
      plugins: [react(), tailwindcss()],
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
  // The app's phone build: the same app as a PWA, which the phone gateway
  // serves over `tailscale serve` (see docs/phone-access.md).
  if (mode === 'phone')
    return {
      base: '/',
      plugins: [react(), tailwindcss(), phonePwa()],
      build: {
        outDir: resolve(integrationDirectory, 'desktop/.build/phone'),
        emptyOutDir: true,
      },
    }
  if (mode === 'desktop-renderer')
    return {
      plugins: [react(), tailwindcss()],
      build: { outDir: 'desktop/.build/renderer', emptyOutDir: true },
    }
  const plugins =
    isPreview && process.env.AGENT_CENTER_DESKTOP === '1'
      ? [desktopPreview({ mode })]
      : await projectPlugins({ mode }).then(({ api, terminal }) =>
          isPreview ? [api, terminal] : [react(), tailwindcss(), api, terminal],
        )
  // Each desktop project has its own Vite process. Sharing optimizer output
  // lets one process replace React chunks still used by another process.
  const projectCacheKey = createHash('sha256')
    .update(resolve(process.env.AC_ROOT ?? integrationDirectory))
    .digest('hex')
    .slice(0, 16)
  return {
    cacheDir: resolve(integrationDirectory, 'node_modules/.vite', projectCacheKey),
    optimizeDeps: {
      include: [
        'swr',
        'swr/infinite',
        'swr/subscription',
        '@dnd-kit/react',
        '@dnd-kit/react/sortable',
        '@dnd-kit/dom',
        '@dnd-kit/helpers',
        '@dnd-kit/collision',
      ],
    },
    plugins,
    server: {
      ...(process.env.AGENT_CENTER_SOURCE === '1' &&
      process.env.AGENT_CENTER_PREVIEW_SOURCES &&
      realpathSync(process.env.AGENT_CENTER_PREVIEW_SOURCES) ===
        realpathSync(integrationDirectory)
        ? {
            fs: {
              allow: [
                integrationDirectory,
                // Preview stages sources outside the checkout and symlinks dependencies.
                realpathSync(resolve(integrationDirectory, 'node_modules')),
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
    build,
  }
})
