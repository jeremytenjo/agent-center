import { codeInspectorPlugin } from 'code-inspector-plugin'

function hasInspector(plugins) {
  return (plugins ?? [])
    .flat(Infinity)
    .some(
      (plugin) =>
        typeof plugin?.name === 'string' && plugin.name.includes('code-inspector'),
    )
}

/** Wrap a Vite config export so the dev server adds Code Inspector. */
export function withViteInspector(exported, settings) {
  return async function viteConfigWithInspector(env) {
    const config =
      (typeof exported === 'function' ? await exported(env) : await exported) ?? {}
    if (env?.command !== 'serve' || hasInspector(config.plugins)) return config
    return {
      ...config,
      plugins: [
        codeInspectorPlugin({
          bundler: 'vite',
          showSwitch: false,
          hotKeys: settings.hotKeys,
        }),
        ...(config.plugins ?? []),
      ],
    }
  }
}
