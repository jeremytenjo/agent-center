import { realpath, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

import { FeatureManagerError, ERROR_CODES } from '../../../errors/FeatureManagerError'

async function isDirectory(path: string): Promise<boolean> {
  const info = await stat(path).catch(() => null)
  return Boolean(info?.isDirectory())
}

async function findRepositoryRoot(props: { cwd: string }): Promise<string | null> {
  let current = resolve(props.cwd)
  const visited: string[] = []
  for (let depth = 0; depth < 12; depth += 1) {
    visited.push(current)
    if (await isDirectory(join(current, 'features'))) return current
    if (await isDirectory(join(current, 'integrations', 'agent-center'))) return current
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return null
}

export async function resolveRepositoryRoot(props: {
  root?: string
  cwd?: string
}): Promise<{ root: string; featuresRoot: string }> {
  const configured = props.root ?? process.env.FM_ROOT
  const candidate = configured
    ? resolve(props.cwd ?? process.cwd(), configured)
    : await findRepositoryRoot({ cwd: props.cwd ?? process.cwd() })

  if (!candidate) {
    throw new FeatureManagerError({
      code: ERROR_CODES.repositoryBoundary,
      message:
        'Could not find a repository root. Run from the repository or pass --root <path>. The root must contain a features/ directory.',
      details: { cwd: props.cwd ?? process.cwd() },
    })
  }

  const root = await realpath(candidate).catch(() => null)
  if (!root || !(await isDirectory(root))) {
    throw new FeatureManagerError({
      code: ERROR_CODES.repositoryBoundary,
      message: `Repository root does not exist or is not a directory: ${candidate}`,
      details: { root: candidate },
    })
  }

  return { root, featuresRoot: join(root, 'features') }
}
