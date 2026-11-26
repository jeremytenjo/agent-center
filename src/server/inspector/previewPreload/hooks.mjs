/*
 * Module hooks for the main preview. Vite bundles its config to a temporary
 * `vite.config.<ext>.timestamp-<hash>.mjs` file (or imports the config
 * directly) and reads its default export; that import is redirected to a
 * module that wraps the config with Code Inspector.
 */
const WRAPPED = 'agent-center-inspector:vite-config'
const ORIGINAL = 'agent-center-inspector=original'
const VITE_CONFIG =
  /[\\/]vite\.config\.(?:[cm]?[jt]s)(?:\.timestamp-[^\\/]+\.mjs)?(?:\?.*)?$/

let settings = null

export function initialize(data) {
  settings = data
}

// The same hooks serve `module.registerHooks` (synchronous, Node 22.15+) and
// `module.register` (asynchronous, older Node), so each step accepts either.
const then = (value, next) =>
  value && typeof value.then === 'function' ? value.then(next) : next(value)

export function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith(WRAPPED)) return { url: specifier, shortCircuit: true }
  return then(nextResolve(specifier, context), (result) => {
    if (
      !settings ||
      !result.url.startsWith('file:') ||
      result.url.includes(ORIGINAL) ||
      !VITE_CONFIG.test(result.url)
    )
      return result
    return {
      url: `${WRAPPED}?target=${encodeURIComponent(result.url)}`,
      format: 'module',
      shortCircuit: true,
    }
  })
}

export function load(url, context, nextLoad) {
  if (!url.startsWith(WRAPPED)) return nextLoad(url, context)
  const target = new URL(url).searchParams.get('target') ?? ''
  const original = `${target}${target.includes('?') ? '&' : '?'}${ORIGINAL}`
  const adapter = new URL('./viteInspector.mjs', import.meta.url).href
  return {
    format: 'module',
    shortCircuit: true,
    source: `import * as original from ${JSON.stringify(original)}
import { withViteInspector } from ${JSON.stringify(adapter)}

export default withViteInspector(original.default, ${JSON.stringify(settings)})
`,
  }
}
