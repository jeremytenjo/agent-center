import { execFile, spawnSync } from 'node:child_process'

/**
 * The one place Agent Center starts the `git` binary. Every caller gets the
 * same environment, buffer limit and result shape, and a failed command never
 * throws unless the caller asks for `runGitOrThrow`.
 */

export type GitResult = {
  ok: boolean
  /** Exit status; `null` when git could not start or was killed. */
  status: number | null
  stdout: string
  stderr: string
}

export type GitProps = {
  /** Working directory; git runs as `git -C <root> ...args`. */
  root: string
  args: string[]
  /** Default 16 MiB. */
  maxBuffer?: number
  /** Extra variables on top of `process.env`. */
  env?: Record<string, string>
  /**
   * Drop inherited `GIT_*` variables (GIT_DIR, GIT_INDEX_FILE, ...) so a parent
   * git process or hook cannot point this command at another repository.
   */
  isolateEnv?: boolean
  /** Text fed to stdin. */
  input?: string
  /** Trim stdout. Default `true`; ignored when `args` contains `-z`. */
  trim?: boolean
  timeoutMs?: number
}

const DEFAULT_MAX_BUFFER = 16 * 1024 * 1024

function gitArgs(props: GitProps): string[] {
  return ['-C', props.root, ...props.args]
}

function gitEnv(props: GitProps): NodeJS.ProcessEnv {
  const inherited = props.isolateEnv
    ? Object.fromEntries(
        Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
      )
    : process.env
  return props.env || props.isolateEnv ? { ...inherited, ...props.env } : process.env
}

function shape(
  props: GitProps,
  stdout: string,
  stderr: string,
  status: number | null,
  failed: boolean,
): GitResult {
  const trimmed = props.trim !== false && !props.args.includes('-z')
  return {
    ok: !failed && status === 0,
    status,
    stdout: trimmed ? stdout.trim() : stdout,
    stderr: stderr.trim(),
  }
}

export function runGitSync(props: GitProps): GitResult {
  const result = spawnSync('git', gitArgs(props), {
    encoding: 'utf8',
    maxBuffer: props.maxBuffer ?? DEFAULT_MAX_BUFFER,
    env: gitEnv(props),
    input: props.input,
    timeout: props.timeoutMs,
  })
  return shape(
    props,
    result.stdout ?? '',
    result.stderr ?? (result.error ? result.error.message : ''),
    result.status,
    Boolean(result.error),
  )
}

export function runGit(props: GitProps): Promise<GitResult> {
  return new Promise((resolve) => {
    const child = execFile(
      'git',
      gitArgs(props),
      {
        encoding: 'utf8',
        maxBuffer: props.maxBuffer ?? DEFAULT_MAX_BUFFER,
        env: gitEnv(props),
        timeout: props.timeoutMs,
      },
      (error, stdout, stderr) => {
        const code = (error as (Error & { code?: unknown }) | null)?.code
        const status = error ? (typeof code === 'number' ? code : null) : 0
        resolve(
          shape(
            props,
            stdout ?? '',
            stderr || (error ? error.message : ''),
            status,
            Boolean(error),
          ),
        )
      },
    )
    child.stdin?.end(props.input)
  })
}

/** Raw bytes of stdout, for binary blobs such as `git show <rev>:<image>`. */
export function runGitBuffer(props: Omit<GitProps, 'trim' | 'input'>): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      gitArgs(props),
      {
        encoding: 'buffer',
        maxBuffer: props.maxBuffer ?? DEFAULT_MAX_BUFFER,
        env: gitEnv(props),
        timeout: props.timeoutMs,
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(String(stderr).trim() || error.message))
          return
        }
        resolve(Buffer.from(stdout))
      },
    )
  })
}

export function gitFailureMessage(result: GitResult): string {
  return result.stderr || result.stdout || 'Git command failed.'
}

/** Runs git and throws with git's own message when it fails. Returns stdout. */
export async function runGitOrThrow(props: GitProps): Promise<string> {
  const result = await runGit(props)
  if (!result.ok) throw new Error(gitFailureMessage(result))
  return result.stdout
}

export function runGitOrThrowSync(props: GitProps): string {
  const result = runGitSync(props)
  if (!result.ok) throw new Error(gitFailureMessage(result))
  return result.stdout
}
