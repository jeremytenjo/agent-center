import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'

import * as ts from 'typescript'

const RESOLVE_EXTENSIONS = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '/index.ts',
  '/index.tsx',
  '/index.js',
]

export const scriptKindForPath = (path: string): ts.ScriptKind => {
  if (path.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (path.endsWith('.js') || path.endsWith('.mjs') || path.endsWith('.cjs'))
    return ts.ScriptKind.JS
  return ts.ScriptKind.TS
}

/**
 * Resolves an import candidate to a real file, trying the module extensions in
 * order. A match whose real path leaves `allowedRoot` is reported as `escaped`
 * instead of being returned.
 */
export async function resolveModuleFile(props: {
  candidate: string
  allowedRoot: string
}): Promise<{ path: string } | { escaped: string } | null> {
  const base = isAbsolute(props.candidate) ? props.candidate : resolve(props.candidate)
  for (const extension of RESOLVE_EXTENSIONS) {
    const path = `${base}${extension}`
    const info = await stat(path).catch(() => null)
    if (!info?.isFile()) continue
    const real = await realpath(path).catch(() => null)
    if (!real) continue
    const relativePath = relative(props.allowedRoot, real)
    if (relativePath.startsWith('..') || isAbsolute(relativePath))
      return { escaped: path }
    return { path: real }
  }
  return null
}
