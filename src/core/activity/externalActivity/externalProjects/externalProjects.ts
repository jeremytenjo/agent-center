import { execFile } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import { promisify } from 'node:util'
import { inspectActivityLocation } from '../../projectActivity/projectActivity'

const git = promisify(execFile)
const gitEnv = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  ),
  LC_ALL: 'C',
}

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
  const result = await git(
    'git',
    [
      '-C',
      path,
      'rev-parse',
      '--path-format=absolute',
      '--show-toplevel',
      '--git-common-dir',
    ],
    {
      env: gitEnv,
      timeout: 700,
      maxBuffer: 16_384,
    },
  ).then(
    (result) => ({ stdout: result.stdout, notRepository: false }),
    (error: { code?: number | string; stderr?: string }) => ({
      stdout: undefined,
      notRepository:
        error.code === 128 && /^fatal: not a git repository\b/.test(error.stderr ?? ''),
    }),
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
  const result = await git('git', ['-C', props.root, 'symbolic-ref', '--short', 'HEAD'], {
    env: gitEnv,
    timeout: 700,
    maxBuffer: 4096,
  }).catch(() => undefined)
  return { branch: result?.stdout.trim() }
}

export async function externalWorktreeList(props: { root: string }) {
  const result = await git(
    'git',
    ['-C', props.root, 'worktree', 'list', '--porcelain', '-z'],
    {
      env: gitEnv,
      timeout: 700,
      maxBuffer: 131_072,
    },
  ).catch(() => undefined)
  return {
    roots:
      result?.stdout
        .split('\0')
        .filter((entry) => entry.startsWith('worktree '))
        .map((entry) => entry.slice('worktree '.length)) ?? [],
  }
}
