import { isEditorialContentPath } from '../../../content/isEditorialContentPath/isEditorialContentPath'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { activityKey } from '../../projectActivity/projectActivity'
import { withinDirectory } from '../../externalActivity/externalProjects/externalProjects'
import { gitObjectId, type GitCommit, type GitObservation } from '../contract'

const execGit = promisify(execFile)
const gitEnv = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  ),
  GIT_NO_LAZY_FETCH: '1',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_TERMINAL_PROMPT: '0',
  LC_ALL: 'C',
}

export async function readGit(props: {
  root: string
  args: string[]
  maxBuffer?: number
  input?: string
}) {
  const command = execGit(
    'git',
    [
      '--no-replace-objects',
      '-C',
      props.root,
      '-c',
      'log.showSignature=false',
      ...props.args,
    ],
    { env: gitEnv, timeout: 8_000, maxBuffer: props.maxBuffer ?? 8 * 1024 * 1024 },
  )
  if (props.input !== undefined) {
    command.child.stdin?.on('error', () => {})
    command.child.stdin?.end(props.input)
  }
  const { stdout } = await command
  return { stdout }
}

type GitRef = { oid: string; commit?: string }

export async function readGitRepository(props: { root: string }) {
  const [identity, references, worktrees] = await Promise.all([
    readGit({
      root: props.root,
      args: [
        'rev-parse',
        '--path-format=absolute',
        '--git-common-dir',
        '--absolute-git-dir',
        '--show-object-format',
        '--is-shallow-repository',
      ],
    }),
    readGit({
      root: props.root,
      args: [
        'for-each-ref',
        '--format=%(refname)%00%(objectname)%00%(objecttype)%00%(*objectname)%00%(*objecttype)',
        'refs/heads',
        'refs/tags',
        'refs/remotes',
      ],
    }).catch(() =>
      readGit({
        root: props.root,
        args: [
          'for-each-ref',
          '--format=%(refname)%00%(objectname)',
          'refs/heads',
          'refs/tags',
          'refs/remotes',
        ],
      }),
    ),
    readGit({ root: props.root, args: ['worktree', 'list', '--porcelain', '-z'] }),
  ])
  const [common, gitDir, format, shallow] = identity.stdout.trimEnd().split('\n')
  if (!common || !gitDir || (format !== 'sha1' && format !== 'sha256'))
    throw new Error('Unsupported Git checkout metadata.')
  const refs = Object.fromEntries(
    references.stdout
      .trimEnd()
      .split('\n')
      .flatMap((line): [string, GitRef][] => {
        const [ref, oid, kind, peeled, peeledKind] = line.split('\0')
        if (!ref || !oid || !gitObjectId.test(oid)) return []
        return [
          [
            ref,
            {
              oid,
              commit:
                kind === 'commit' || (kind === undefined && !ref.startsWith('refs/tags/'))
                  ? oid
                  : peeledKind === 'commit' && gitObjectId.test(peeled)
                    ? peeled
                    : undefined,
            },
          ],
        ]
      }),
  )
  const entries = worktrees.stdout.split('\0\0').flatMap((record) => {
    const fields = record.split('\0')
    if (!fields[0]?.startsWith('worktree ')) return []
    if (fields.includes('bare')) return []
    const oid = fields.find((field) => field.startsWith('HEAD '))?.slice(5)
    return [
      {
        root: fields[0].slice(9),
        oid: oid && gitObjectId.test(oid) && !/^0+$/.test(oid) ? oid : undefined,
        branch: fields.find((field) => field.startsWith('branch '))?.slice(7),
      },
    ]
  })
  return { common, gitDir, format, shallow: shallow === 'true', refs, entries }
}

type LogCursor = {
  stamp: string
  file: string
  size: number
  anchor: string
  lastOid?: string
}
const logWindow = 256 * 1024

function operationDetails(props: {
  action: string
  ref: string
}): Pick<
  GitObservation,
  'kind' | 'strategy' | 'sourceRef' | 'previousRef' | 'sourceRevision' | 'scope'
> {
  const scope = props.ref.startsWith('refs/remotes/') ? 'remote-tracking' : 'local'
  if (props.ref.startsWith('refs/tags/')) return { kind: 'ref-updated', scope }
  if (scope === 'remote-tracking') return { kind: 'remote-ref-updated', scope }
  if (props.action.startsWith('commit (merge):'))
    return { kind: 'merge', strategy: 'merge-commit', scope }
  const merge = /^(?:merge|pull)(?: (.*?))?: (Fast-forward|Merge made by .+)$/.exec(
    props.action,
  )
  if (merge)
    return {
      kind: merge[2] === 'Fast-forward' ? 'fast-forward' : 'merge',
      strategy: merge[2] === 'Fast-forward' ? 'fast-forward' : 'merge-commit',
      sourceRef: props.action.startsWith('merge ') ? merge[1] : undefined,
      scope,
    }
  if (/^cherry-pick(?: \([^)]*\))?:/.test(props.action))
    return { kind: 'cherry-pick', strategy: 'cherry-pick', scope }
  if (/^rebase(?: \([^)]*\))?:/.test(props.action)) {
    const onto = / onto ([0-9a-f]+)$/.exec(props.action)?.[1]
    return {
      kind: 'rebase',
      strategy: 'rebase',
      scope,
      sourceRevision: onto && gitObjectId.test(onto) ? onto : undefined,
    }
  }
  if (/^revert(?: \([^)]*\))?:/.test(props.action)) return { kind: 'revert', scope }
  if (/^commit(?: \([^)]*\))?:/.test(props.action)) return { kind: 'commit', scope }
  const checkout = /^checkout: moving from (\S+) to (\S+)$/.exec(props.action)
  if (checkout)
    return {
      kind: 'head-changed',
      scope,
      previousRef: checkout[1],
      sourceRef: checkout[2],
    }
  if (props.action.startsWith('branch: Created from '))
    return { kind: 'branch-created', sourceRef: props.action.slice(21), scope }
  return {
    kind:
      props.ref === 'HEAD'
        ? 'head-changed'
        : props.ref.startsWith('refs/heads/')
          ? 'branch-updated'
          : 'ref-updated',
    scope,
  }
}

export async function readGitReflog(props: {
  directory: string
  ref: string
  checkoutId?: string
  previous?: LogCursor
}): Promise<{
  cursor?: LogCursor
  observations: { key: string; event: GitObservation }[]
  capped?: boolean
}> {
  if (
    props.ref
      .split('/')
      .some((segment) => !segment || segment === '.' || segment === '..')
  )
    return { observations: [] }
  const path = join(props.directory, 'logs', props.ref)
  const resolved = await realpath(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (
    resolved !== path ||
    !resolved ||
    withinDirectory({ directory: props.directory, path: resolved }).relativePath ===
      undefined
  )
    return { observations: [] }
  const handle = await open(
    resolved,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  )
  try {
    const info = await handle.stat({ bigint: true })
    if (
      !info.isFile() ||
      info.nlink !== 1n ||
      info.size > BigInt(Number.MAX_SAFE_INTEGER)
    )
      return { observations: [] }
    const file = [info.dev, info.ino, info.birthtimeNs].join(':')
    const stamp = [file, info.size, info.mtimeNs, info.ctimeNs].join(':')
    if (props.previous?.stamp === stamp)
      return { observations: [], cursor: props.previous }
    const size = Number(info.size)
    const previous = props.previous
    let start = Math.max(0, size - logWindow)
    let gap = start > 0
    if (previous?.file === file && previous.size >= start && previous.size <= size) {
      const anchor = Buffer.alloc(Math.min(previous.size, 128))
      await handle.read(anchor, 0, anchor.length, previous.size - anchor.length)
      if (createHash('sha256').update(anchor).digest('hex') === previous.anchor) {
        start = previous.size
        gap = false
      }
    }
    const buffer = Buffer.alloc(size - start)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start)
    const current = await handle.stat({ bigint: true })
    if (
      bytesRead !== buffer.length ||
      current.size !== info.size ||
      current.ctimeNs !== info.ctimeNs
    )
      throw new Error('Git reflog changed during collection. Retry reconciliation.')
    const anchor = Buffer.alloc(Math.min(size, 128))
    await handle.read(anchor, 0, anchor.length, size - anchor.length)
    // A writer can briefly leave an incomplete final line. Leave the cursor retryable.
    if (buffer.length > 0 && buffer.at(-1) !== 10)
      throw new Error('Incomplete Git reflog entry.')
    const lines = buffer.toString('utf8').split('\n')
    if (gap) lines.shift()
    const repetitions = new Map<string, number>()
    const observations = lines.flatMap((line) => {
      const record = /^([0-9a-f]+) ([0-9a-f]+) .* (\d{1,12}) [+-]\d{4}\t(.*)$/.exec(line)
      if (!record || !gitObjectId.test(record[1]) || !gitObjectId.test(record[2]))
        return []
      const date = new Date(Number(record[3]) * 1000)
      if (!Number.isFinite(date.getTime())) return []
      const occurredAt = date.toISOString()
      const operation = record[4].slice(0, 2048)
      const keyParts = [
        props.ref,
        props.checkoutId ?? '',
        record[1],
        record[2],
        occurredAt,
        operation,
      ]
      const fingerprint = activityKey({ parts: keyParts })
      const repeat = repetitions.get(fingerprint) ?? 0
      repetitions.set(fingerprint, repeat + 1)
      // Their full reflog messages can contain personal identities. Persist only
      // the operation, source locator, timestamp and exact ref transition.
      return [
        {
          key: activityKey({ parts: [fingerprint, repeat] }),
          event: {
            ...operationDetails({ action: operation, ref: props.ref }),
            source: 'git-reflog' as const,
            occurredAt,
            ref: props.ref,
            checkoutId: props.checkoutId,
            oid: /^0+$/.test(record[2]) ? undefined : record[2],
            previousOid: /^0+$/.test(record[1]) ? undefined : record[1],
            operation: operation.split(':', 1)[0],
          },
        },
      ]
    })
    return {
      observations,
      cursor: {
        stamp,
        file,
        size,
        anchor: createHash('sha256').update(anchor).digest('hex'),
        lastOid: observations.length ? observations.at(-1)?.event.oid : previous?.lastOid,
      },
      capped: gap,
    }
  } finally {
    await handle.close()
  }
}

export function classifyGitPaths(props: {
  paths: string[]
  featuresPath: string
  complete: boolean
}): { classification: GitCommit['classification'] } {
  if (!props.complete) return { classification: 'unknown' }
  if (!props.paths.length) return { classification: 'empty' }
  const types = new Set(
    props.paths.map((path) => {
      if (isEditorialContentPath({ path, featuresPath: props.featuresPath }).editorial) return 'content'
      const featurePrefix = props.featuresPath ? props.featuresPath + '/' : ''
      const scoped =
        featurePrefix && path.startsWith(featurePrefix)
          ? path.slice(featurePrefix.length).split('/').slice(1).join('/')
          : path
      if (scoped.startsWith('.agent-center/')) return 'operational'
      if (
        /^(?:(?:content|posts|changelogs|development-context)\/|CHANGELOG(?:\.[^/]+)?$)/i.test(
          scoped,
        )
      )
        return 'content'
      return 'implementation'
    }),
  )
  return {
    classification:
      types.size === 1
        ? ([...types][0] as GitCommit['classification'])
        : types.has('implementation')
          ? 'mixed'
          : 'content',
  }
}

export type IndexedGitCommit = GitCommit & { sessionTokens: string[] }

export async function readGitCommits(props: {
  root: string
  revisions: string[]
  featuresPath: string
  shallowBoundaries: ReadonlySet<string>
}) {
  if (!props.revisions.length) return { commits: [] as IndexedGitCommit[] }
  if (!props.revisions.every((oid) => gitObjectId.test(oid)))
    throw new Error('Expected full Git object IDs.')
  const { stdout } = await readGit({
    root: props.root,
    args: [
      'log',
      '--no-walk=unsorted',
      '--format=format:%x00%x00%H%x00%P%x00%aI%x00%cI%x00%s%x00%B%x00%(trailers:key=Agent-Center-Session,valueonly,unfold,separator=%x1f)%x00',
      '--name-only',
      '-z',
      '--root',
      '--diff-merges=first-parent',
      '--no-renames',
      '--no-ext-diff',
      '--no-textconv',
      ...props.revisions,
      '--',
    ],
  })
  const records = stdout.split(/\0\0(?=[0-9a-f]{40}(?:[0-9a-f]{24})?\0)/).slice(1)
  const commits = records.map((record): IndexedGitCommit => {
    const [oid, parents, author, committer, subject, message, trailers, ...names] =
      record.split('\0')
    if (names[0]?.startsWith('\n')) names[0] = names[0].slice(1)
    const complete = !props.shallowBoundaries.has(oid)
    const paths = complete ? names.filter(Boolean) : []
    return {
      oid,
      parents: parents.split(' ').filter(Boolean),
      authoredAt: Number.isFinite(Date.parse(author))
        ? new Date(author).toISOString()
        : '',
      committedAt: Number.isFinite(Date.parse(committer))
        ? new Date(committer).toISOString()
        : '',
      subject: subject.slice(0, 4096),
      message: message.slice(0, 65_536),
      paths,
      sessionTokens: [
        ...new Set(
          trailers
            .split('\x1f')
            .map((value) => value.trim())
            .filter((value) => /^[\w:.-]{1,512}$/.test(value)),
        ),
      ].slice(0, 100),
      complete,
      ...classifyGitPaths({ paths, complete, featuresPath: props.featuresPath }),
    }
  })
  if (commits.length !== new Set(props.revisions).size)
    throw new Error('Could not parse all Git commit objects.')
  const resolved = await Promise.all(
    commits.map(async (commit) =>
      props.shallowBoundaries.has(commit.oid)
        ? {
            ...commit,
            parents: (
              await readGitCommitWithoutDiff({ root: props.root, oid: commit.oid })
            ).commit.parents,
          }
        : commit,
    ),
  )
  return { commits: resolved }
}

export async function readShallowBoundaries(props: { common: string; shallow: boolean }) {
  if (!props.shallow) return { boundaries: new Set<string>() }
  const path = join(props.common, 'shallow')
  const info = await stat(path)
  if (info.size > 1024 * 1024 || (await realpath(path)) !== path)
    throw new Error('Unsupported Git shallow metadata.')
  const handle = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  )
  try {
    const buffer = Buffer.alloc(info.size)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    if (bytesRead !== info.size)
      throw new Error('Shallow metadata changed during collection.')
    return {
      boundaries: new Set(
        buffer
          .toString('utf8')
          .split('\n')
          .filter((oid) => gitObjectId.test(oid)),
      ),
    }
  } finally {
    await handle.close()
  }
}

export async function readGitCommitWithoutDiff(props: {
  root: string
  oid: string
}): Promise<{ commit: IndexedGitCommit }> {
  if (!gitObjectId.test(props.oid)) throw new Error('Expected a full Git object ID.')
  const { stdout } = await readGit({
    root: props.root,
    args: ['cat-file', 'commit', props.oid],
  })
  const bodyStart = stdout.indexOf('\n\n')
  if (bodyStart < 0) throw new Error('Git commit header is incomplete.')
  const header = stdout.slice(0, bodyStart).split('\n')
  const message = stdout.slice(bodyStart + 2)
  const timestamp = (line: string | undefined) => {
    const seconds = / (\d+) [+-]\d{4}$/.exec(line ?? '')?.[1]
    const time = new Date(Number(seconds) * 1000)
    return Number.isFinite(time.getTime()) ? time.toISOString() : ''
  }
  return {
    commit: {
      oid: props.oid,
      parents: header
        .filter((line) => line.startsWith('parent '))
        .map((line) => line.slice(7))
        .filter((oid) => gitObjectId.test(oid)),
      authoredAt: timestamp(header.find((line) => line.startsWith('author '))),
      committedAt: timestamp(header.find((line) => line.startsWith('committer '))),
      subject: message
        .trimStart()
        .split('\n\n', 1)[0]
        .replaceAll('\n', ' ')
        .slice(0, 4096),
      message: message.slice(0, 65_536),
      paths: [],
      sessionTokens: [],
      classification: 'unknown',
      complete: false,
    },
  }
}
