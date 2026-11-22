import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export type PreviewFramework = 'expo' | 'vite' | 'next' | 'webpack' | 'unknown'

function readPackage(root: string): {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
} | null {
  try {
    const value: unknown = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    return value as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
  } catch {
    return null
  }
}

/** Detect the tool that serves the preview so the inspector can match it. */
export function detectPreviewFramework(props: { root: string }): {
  framework: PreviewFramework
} {
  const packageJson = readPackage(props.root)
  const dependencies = {
    ...packageJson?.dependencies,
    ...packageJson?.devDependencies,
  }
  const has = (name: string): boolean => Boolean(dependencies[name])
  const hasFile = (names: string[]): boolean =>
    names.some((name) => existsSync(join(props.root, name)))
  if (
    has('expo') ||
    has('react-native') ||
    hasFile(['metro.config.js', 'metro.config.cjs', 'metro.config.mjs'])
  )
    return { framework: 'expo' }
  if (has('next') || hasFile(['next.config.js', 'next.config.mjs', 'next.config.ts']))
    return { framework: 'next' }
  if (has('vite') || hasFile(['vite.config.js', 'vite.config.mjs', 'vite.config.ts']))
    return { framework: 'vite' }
  if (
    has('webpack') ||
    has('@rspack/core') ||
    has('@rsbuild/core') ||
    hasFile(['webpack.config.js', 'rsbuild.config.ts'])
  )
    return { framework: 'webpack' }
  return { framework: 'unknown' }
}
