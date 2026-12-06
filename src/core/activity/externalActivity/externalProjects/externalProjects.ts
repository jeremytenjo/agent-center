import { realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import { runGit } from '../../../git/runGit/runGit'
import { inspectActivityLocation } from '../../projectActivity/projectActivity'

const gitEnv = { LC_ALL: 'C' }

export function withinDirectory(props: { directory: string; path: string }): {
  relativePath?: string
} {
  const part = relative(props.directory, props.path)
  return part === '..' ||
    part.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')) ||
    isAbsolute(part)
    ? {}
    : { relativePath: part.replaceAll('\\', '/') }
}

export async function findExternalCheckout(props: {
  cwd: string
  explicit?: boolean
}): Promise<{
  location?: Awaited<ReturnType<typeof inspectActivityLocation>>['location']
  common?: string
  notRepository?: boolean
}> {
  if (!isAbsolute(props.cwd) || props.cwd.includes('\0') || props.cwd.length > 4096)
    return {}
  const path = await realpath(props.cwd).catch(() => undefined)
  if (!path) return {}
  const result = await runGit({
    root: path,
    args: ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'],
    env: gitEnv,
    isolateEnv: true,
    trim: false,
    timeoutMs: 700,
    maxBuffer: 16_384,
  }).then((git) =>
    git.ok
      ? { stdout: git.stdout, notRepository: false }
      : {
          stdout: undefined,
          notRepository:
            git.status === 128 && /^fatal: not a git repository\b/.test(git.stderr),
        },
  )
  if (!result.stdout && (!props.explicit || !result.notRepository))
    return { notRepository: result.notRepository }
  const [reported, common] = result.stdout?.trimEnd().split('\n') ?? [path]
  const root = await realpath(resolve(reported)).catch(() => undefined)
  if (!root || (props.explicit && root !== path)) return {}
  const { location } = await inspectActivityLocation({ root })
  if (!location.checkoutWitness) return {}
  return {
    location,
    common: common ? await realpath(common).catch(() => undefined) : undefined,
  }
}

export async function externalWorktreeBranch(props: { root: string }) {
  const result = await runGit({
    root: props.root,
    args: ['symbolic-ref', '--short', 'HEAD'],
    env: gitEnv,
    isolateEnv: true,
    timeoutMs: 700,
    maxBuffer: 4096,
  })
  return { branch: result.ok ? result.stdout : undefined }
}

export async function externalWorktreeList(props: { root: string }) {
  const result = await runGit({
    root: props.root,
    args: ['worktree', 'list', '--porcelain', '-z'],
    env: gitEnv,
    isolateEnv: true,
    timeoutMs: 700,
    maxBuffer: 131_072,
  })
  return {
    roots: result.ok
      ? result.stdout
          .split('\0')
          .filter((entry) => entry.startsWith('worktree '))
          .map((entry) => entry.slice('worktree '.length))
      : [],
  }
}
