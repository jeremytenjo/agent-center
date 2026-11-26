import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { getProjectRecord, startServer } from '@jeremytenjo/code-inspector-core'

function isWebDevelopmentBundle(url) {
  const request = new URL(url || '/', 'http://localhost')
  return (
    request.pathname.endsWith('.bundle') &&
    request.searchParams.get('platform') === 'web' &&
    request.searchParams.get('dev') === 'true'
  )
}

const HOT_KEY_ALIASES = {
  control: 'ctrlKey',
  ctrl: 'ctrlKey',
  option: 'altKey',
  alt: 'altKey',
  command: 'metaKey',
  cmd: 'metaKey',
  meta: 'metaKey',
  shift: 'shiftKey',
}

function normalizeHotKeys(hotKeys) {
  if (!hotKeys) return hotKeys
  return hotKeys.map(
    (key) => HOT_KEY_ALIASES[String(key).trim().toLowerCase()] || key,
  )
}

function resolveEditorCli(editor) {
  if (!editor || process.env.CODE_EDITOR || editor.includes('/') || editor.includes('\\'))
    return
  const cli = process.env.PATH?.split(delimiter)
    .map((directory) => join(directory, editor))
    .find(existsSync)
  if (cli) process.env.CODE_EDITOR = cli
}

/**
 * Add click-to-source inspection to Expo web bundles. This is the Metro adapter
 * from @jeremytenjo/code-inspector-metro, kept in-tree so Agent Center owns the
 * Metro integration and only depends on the shared inspector core.
 */
export async function withCodeInspectorMetro(config, options) {
  if (!options.projectRoot || !options.injectTo) {
    throw new Error('Code Inspector Metro requires projectRoot and injectTo.')
  }
  const hotKeys = normalizeHotKeys(options.hotKeys)
  resolveEditorCli(options.editor)
  const originalTransformerPath = config.transformer?.babelTransformerPath
  if (!originalTransformerPath) {
    throw new Error('Code Inspector Metro requires an existing Babel transformer.')
  }
  const record = {
    output: join(options.projectRoot, 'node_modules/.cache/code-inspector-metro'),
    root: options.projectRoot,
    envDir: options.projectRoot,
    entry: '',
    port: 0,
  }
  const inspectorOptions = {
    bundler: 'metro',
    showSwitch: options.showSwitch ?? false,
    hotKeys,
    editor: options.editor,
    pathType: 'relative',
  }
  let serverStartup

  const ensureInspectorServer = () => {
    if (serverStartup) return serverStartup
    serverStartup = startServer(inspectorOptions, record).catch((error) => {
      serverStartup = undefined
      throw error
    })
    return serverStartup
  }
  // Start the server before Metro's workers read this config. The injected
  // client calls the server's port, and Metro caches transformed files across
  // runs, so the port is part of the transform cache key (see transformer.cjs).
  await ensureInspectorServer()
  const port = getProjectRecord(record)?.port || 0
  process.env.CODE_INSPECTOR_METRO_CONFIG = JSON.stringify({
    projectRoot: options.projectRoot,
    injectTo: options.injectTo,
    showSwitch: options.showSwitch ?? false,
    hotKeys,
    editor: options.editor,
    originalTransformerPath,
    port,
  })
  const originalEnhance = config.server?.enhanceMiddleware

  const moduleUrl = import.meta.url
  return {
    ...config,
    server: {
      ...config.server,
      enhanceMiddleware(middleware, metroServer) {
        const enhanced =
          originalEnhance?.call(config.server, middleware, metroServer) || middleware
        return (request, response, next) => {
          if (!isWebDevelopmentBundle(request.url)) {
            enhanced(request, response, next)
            return
          }
          void ensureInspectorServer().then(
            () => enhanced(request, response, next),
            next,
          )
        }
      },
    },
    transformer: {
      ...config.transformer,
      babelTransformerPath: fileURLToPath(new URL('./transformer.cjs', moduleUrl)),
    },
  }
}
