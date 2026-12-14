/*
 * Loaded into every Node process of the main preview through NODE_OPTIONS
 * (`--import`). It adds Code Inspector to Vite and Next.js dev servers as their
 * config loads, so the project's files and dev scripts stay untouched and a
 * dev script that starts its servers through another tool still gets it.
 * It does nothing in processes that never load a Vite or Next.js config.
 */
import * as nodeModule from 'node:module'
import { dirname, sep } from 'node:path'

const { createRequire } = nodeModule

const settings = (() => {
  try {
    return JSON.parse(process.env.AGENT_CENTER_INSPECTOR_PRELOAD ?? '')
  } catch {
    return null
  }
})()

if (settings) {
  // Use async `module.register` instead of synchronous `module.registerHooks`:
  // in Node 24, `registerHooks` runs for CJS and conflicts with other loaders
  // like `tsx` (ERR_INVALID_RETURN_PROPERTY_VALUE on `load` source) and breaks
  // CJS tools that read `require.extensions` (such as Next.js).
  if (typeof nodeModule.register === 'function') {
    nodeModule.register('./hooks.mjs', import.meta.url, { data: settings })
  }
  patchNextConfig(settings)
}

/**
 * Next.js loads next.config through `next/dist/server/config` from CommonJS,
 * in the CLI and again in its server worker. Wrap that loader so the dev
 * server's config carries the inspector.
 */
function patchNextConfig(options) {
  const require = createRequire(import.meta.url)
  const Module = require('node:module')
  const configSuffix = `${sep}next${sep}dist${sep}server${sep}config.js`
  const wrapped = new WeakMap()
  // A copy of the plugin runs from the project (see nextInspector.mjs); its
  // bare imports resolve from Agent Center's install of the plugin.
  const originalResolve = Module._resolveFilename
  Module._resolveFilename = function resolveFilename(request, parent, ...rest) {
    const redirect =
      typeof request === 'string' &&
      !request.startsWith('.') &&
      !request.startsWith('/') &&
      !request.startsWith('node:') &&
      typeof parent?.filename === 'string'
        ? globalThis.__agentCenterInspectorRedirects?.find((entry) =>
            parent.filename.startsWith(entry.from),
          )
        : undefined
    if (redirect) {
      try {
        return originalResolve.call(this, request, parent, ...rest)
      } catch {
        return originalResolve.call(
          this,
          request,
          {
            ...parent,
            filename: redirect.to,
            paths: Module._nodeModulePaths(dirname(redirect.to)),
          },
          ...rest,
        )
      }
    }
    return originalResolve.call(this, request, parent, ...rest)
  }
  const originalLoad = Module._load
  Module._load = function load(request, parent, isMain) {
    const exports = originalLoad.apply(this, arguments)
    if (
      typeof request !== 'string' ||
      !/(^|[\\/])config(\.js)?$/.test(request) ||
      !exports ||
      typeof exports !== 'object'
    )
      return exports
    let filename
    try {
      filename = Module._resolveFilename(request, parent, isMain)
    } catch {
      return exports
    }
    if (!filename.endsWith(configSuffix) || typeof exports.default !== 'function')
      return exports
    const cached = wrapped.get(exports)
    if (cached) return cached
    const loadConfig = exports.default
    const withInspector = async function loadConfigWithInspector(phase, dir, ...rest) {
      const config = await loadConfig.call(this, phase, dir, ...rest)
      if (phase !== 'phase-development-server' || typeof dir !== 'string') return config
      try {
        const { withNextInspector } = await import('./nextInspector.mjs')
        return await withNextInspector(config, options, dir)
      } catch (error) {
        console.warn(`[agent-center] Code Inspector was not added to Next.js: ${error}`)
        return config
      }
    }
    const proxy = new Proxy(exports, {
      get(target, property, receiver) {
        if (property === 'default') return withInspector
        return Reflect.get(target, property, receiver)
      },
    })
    wrapped.set(exports, proxy)
    return proxy
  }
}
