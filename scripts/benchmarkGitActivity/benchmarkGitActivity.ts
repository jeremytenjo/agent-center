import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import {
  getDatabase,
  closeDatabase,
} from '../../src/core/database/databaseConnection/databaseConnection'
import {
  inspectActivityLocation,
  registerActivityLocation,
} from '../../src/core/activity/projectActivity/projectActivity'
import { reconcileGitActivity } from '../../src/core/activity/gitActivity/reconcileGitActivity/reconcileGitActivity'
import { correlateGitActivity } from '../../src/core/activity/gitActivity/gitCorrelation/gitCorrelation'
import { ingestActivity } from '../../src/core/activity/activityStorage/activityStorage'

const directory = mkdtempSync(join(tmpdir(), 'agent-center-git-benchmark-'))
process.env.AGENT_CENTER_DATABASE_PATH = join(directory, 'db', 'activity.sqlite')

function git(props: { root: string; args: string[]; input?: string }) {
  const stdout = execFileSync('git', ['-C', props.root, ...props.args], {
    encoding: 'utf8',
    input: props.input,
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim()
  return { stdout }
}

async function fixture(props: { name: string; count: number }) {
  const root = join(directory, props.name)
  mkdirSync(root)
  git({ root, args: ['init', '-b', 'trunk'] })
  git({ root, args: ['config', 'user.name', 'Benchmark'] })
  git({ root, args: ['config', 'user.email', 'benchmark@example.invalid'] })
  const lines = Array.from({ length: props.count }, (_, index) => {
    const i = index + 1
    const subject = 'Change component ' + i
    const data = 'export const value = ' + i + '\n'
    return [
      'commit refs/heads/trunk',
      'mark :' + i,
      'committer Benchmark <benchmark@example.invalid> ' + (1_750_000_000 + i) + ' +0000',
      'data ' + Buffer.byteLength(subject),
      subject,
      ...(i > 1 ? ['from :' + (i - 1)] : []),
      'M 100644 inline src/component-' + (i % 100) + '.ts',
      'data ' + Buffer.byteLength(data),
      data,
    ].join('\n')
  })
  git({ root, args: ['fast-import', '--quiet'], input: lines.join('\n') + '\ndone\n' })
  git({ root, args: ['reset', '--hard', 'trunk'] })
  Array.from({ length: 10 }, (_, index) =>
    git({ root, args: ['branch', 'topic-' + index, 'trunk~' + index * 5] }),
  )
  const { location } = await inspectActivityLocation({ root })
  const { project } = registerActivityLocation({ location })
  return {
    root,
    project,
    common: join(root, '.git'),
    checkouts: [{ root, checkoutId: location.checkoutWitness! }],
    excludedRoots: new Set<string>(),
  }
}

async function measure<Result>(props: { work: () => Promise<Result> }) {
  const time = performance.now()
  const result = await props.work()
  return { ms: Number((performance.now() - time).toFixed(2)), result }
}

function size() {
  const { database } = getDatabase({})
  database.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()
  return { bytes: statSync(process.env.AGENT_CENTER_DATABASE_PATH!).size }
}

try {
  const primary = await fixture({ name: 'primary', count: 750 })
  const extras = await Promise.all(
    Array.from({ length: 3 }, (_, index) =>
      fixture({ name: 'extra-' + index, count: 400 }),
    ),
  )
  const baseline = size()
  const initial = await measure({
    work: async () => {
      let indexed = 0
      for (;;) {
        const page = await reconcileGitActivity({ repository: primary })
        indexed += page.commits
        if (!page.pending) return { indexed }
        if (!page.commits) throw new Error('Historical index stopped making progress.')
      }
    },
  })
  const sizeAfterInitial = size()
  const unchanged = await measure({
    work: async () => [
      await reconcileGitActivity({ repository: primary }),
      await reconcileGitActivity({ repository: primary }),
      await reconcileGitActivity({ repository: primary }),
    ],
  })
  const before = git({ root: primary.root, args: ['rev-parse', 'HEAD'] }).stdout
  const { project } = primary
  const at = new Date().toISOString()
  ingestActivity({
    project,
    origin: 'live',
    events: [],
    sessions: [
      {
        id: 'benchmark-session',
        conversationId: 'benchmark-conversation',
        startedAt: at,
      },
    ],
  })
  const { repositoryId } = unchanged.result[0]
  await correlateGitActivity({ repository: primary, repositoryId })
  writeFileSync(join(primary.root, 'update.ts'), 'export const update = true\n')
  git({ root: primary.root, args: ['add', 'update.ts'] })
  git({
    root: primary.root,
    args: ['commit', '-qm', 'Update\n\nAgent-Center-Session: benchmark-session'],
  })
  const singleCommit = await measure({
    work: () => reconcileGitActivity({ repository: primary }),
  })
  const correlation = await measure({
    work: () => correlateGitActivity({ repository: primary, repositoryId }),
  })
  git({ root: primary.root, args: ['reset', '--hard', before] })
  writeFileSync(join(primary.root, 'replacement.ts'), 'export const replacement = true\n')
  git({ root: primary.root, args: ['add', 'replacement.ts'] })
  git({ root: primary.root, args: ['commit', '-qm', 'Rewritten tip'] })
  const rewrite = await measure({
    work: () => reconcileGitActivity({ repository: primary }),
  })
  const multipleRepositories = await measure({
    work: async () => {
      const first = await Promise.all(
        extras.map((repository) => reconcileGitActivity({ repository })),
      )
      const second = await Promise.all(
        extras.map((repository) => reconcileGitActivity({ repository })),
      )
      return {
        indexed: [...first, ...second].reduce((total, page) => total + page.commits, 0),
      }
    },
  })
  const total = size()
  process.stdout.write(
    JSON.stringify(
      {
        initial,
        unchangedAverageMs: Number((unchanged.ms / unchanged.result.length).toFixed(2)),
        singleCommit,
        correlation,
        rewrite,
        multipleRepositories,
        storage: {
          baselineBytes: baseline.bytes,
          initialBytes: sizeAfterInitial.bytes - baseline.bytes,
          totalBytes: total.bytes - baseline.bytes,
        },
      },
      null,
      2,
    ) + '\n',
  )
} finally {
  closeDatabase({})
  rmSync(directory, { force: true, recursive: true })
}
