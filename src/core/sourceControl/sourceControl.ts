import { execFile } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { promisify } from 'node:util'

import { resolveProjectFile } from '../repositories/projectFiles/projectFiles'
import { getProjectMedia, type ProjectMedia } from '../../lib/projectMedia/projectMedia'
import { buildGitRemoteLink, type GitRemoteLink } from '../../lib/gitRemote/gitRemote'

const execFileAsync = promisify(execFile)

const maxMediaBytes = 25 * 1024 * 1024

export type SourceControlFile = {
  path: string
  status: string
  untracked: boolean
  staged: boolean
  unstaged: boolean
}

export type SourceControlCommit = {
  hash: string
  shortHash: string
  subject: string
  author: string
  timestamp: number
}

export type SourceControlStatus = {
  isRepo: boolean
  branch: string
  upstream: string | null
  ahead: number
  behind: number
  files: SourceControlFile[]
  changedFiles: number
  commits: SourceControlCommit[]
  remoteLink: GitRemoteLink | null
}

type GitResult = { ok: boolean; stdout: string; stderr: string }

const runGit = async (props: {
  root: string
  args: string[]
  allowFailure?: boolean
}): Promise<GitResult> => {
  try {
    const result = await execFileAsync('git', props.args, {
      cwd: props.root,
      env: process.env,
      maxBuffer: 12 * 1024 * 1024,
    })
    return { ok: true, stdout: result.stdout, stderr: result.stderr }
  } catch (error) {
    const failure = error as Error & { stdout?: string; stderr?: string; code?: number }
    const result = {
      ok: false,
      stdout: failure.stdout ?? '',
      stderr: failure.stderr ?? failure.message,
    }
    if (props.allowFailure) return result
    throw new Error(result.stderr.trim() || result.stdout.trim() || 'Git command failed.')
  }
}

const runGitBuffer = (props: { root: string; args: string[] }): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    execFile(
      'git',
      props.args,
      {
        cwd: props.root,
        env: process.env,
        encoding: 'buffer',
        maxBuffer: maxMediaBytes,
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

const fileLetter = (status: string, untracked: boolean): string => {
  if (untracked) return 'U'
  if (status.includes('D')) return 'D'
  if (status.includes('R')) return 'R'
  if (status.includes('C')) return 'C'
  if (status.includes('A')) return 'A'
  return 'M'
}

const parseFiles = (stdout: string): SourceControlFile[] => {
  const tokens = stdout.split('\0')
  const files: SourceControlFile[] = []
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (!token || token.length < 4) continue
    const code = token.slice(0, 2)
    const path = token.slice(3)
    if (!path) continue
    if (code.includes('R') || code.includes('C')) index += 1
    const untracked = code === '??'
    files.push({
      path,
      status: fileLetter(code, untracked),
      untracked,
      staged: !untracked && code[0] !== ' ',
      unstaged: !untracked && code[1] !== ' ',
    })
  }
  return files.sort((left, right) => left.path.localeCompare(right.path))
}

const readRemoteUrls = async (props: {
  root: string
  names: string[]
}): Promise<{ name: string; url: string }[]> => {
  const resolved = await Promise.all(
    props.names.map(async (name) => {
      const result = await runGit({
        root: props.root,
        args: ['remote', 'get-url', name],
        allowFailure: true,
      })
      return result.ok && result.stdout.trim()
        ? { name, url: result.stdout.trim() }
        : null
    }),
  )
  return resolved.filter((candidate) => candidate !== null)
}

const readTrackedBranch = (props: {
  branch: string
  upstream: string | null
}): string => {
  if (!props.upstream) return props.branch
  const separator = props.upstream.indexOf('/')
  if (separator < 0) return props.branch
  return props.upstream.slice(separator + 1)
}

const readRemoteLink = async (props: {
  root: string
  branch: string
  upstream: string | null
}): Promise<{ remoteLink: GitRemoteLink | null }> => {
  const names: string[] = []
  if (props.branch && props.branch !== 'HEAD') {
    const configured = await runGit({
      root: props.root,
      args: ['config', '--get', `branch.${props.branch}.remote`],
      allowFailure: true,
    })
    const name = configured.ok ? configured.stdout.trim() : ''
    if (name && name !== '.') names.push(name)
  }
  const trackedBranch = readTrackedBranch({
    branch: props.branch,
    upstream: props.upstream,
  })
  const linkFor = (candidates: { name: string; url: string }[]) =>
    candidates
      .map(
        (candidate) =>
          buildGitRemoteLink({
            remote: candidate.name,
            url: candidate.url,
            branch: trackedBranch,
          }).link,
      )
      .find((link) => link !== null) ?? null
  const preferred = linkFor(
    await readRemoteUrls({
      root: props.root,
      names: Array.from(new Set([...names, 'origin'])),
    }),
  )
  if (preferred) return { remoteLink: preferred }
  const remotes = await runGit({
    root: props.root,
    args: ['remote'],
    allowFailure: true,
  })
  if (!remotes.ok) return { remoteLink: null }
  const fallback = linkFor(
    await readRemoteUrls({
      root: props.root,
      names: Array.from(
        new Set(
          remotes.stdout
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean),
        ),
      ),
    }),
  )
  return { remoteLink: fallback }
}

export async function readGitCheckout(props: {
  root: string
}): Promise<{ isRepo: boolean }> {
  const inside = await runGit({
    root: props.root,
    args: ['rev-parse', '--is-inside-work-tree'],
    allowFailure: true,
  })
  return { isRepo: inside.ok && inside.stdout.trim() === 'true' }
}

export async function getSourceControlStatus(props: {
  root: string
}): Promise<SourceControlStatus> {
  if (!(await readGitCheckout({ root: props.root })).isRepo) {
    return {
      isRepo: false,
      branch: '',
      upstream: null,
      ahead: 0,
      behind: 0,
      files: [],
      changedFiles: 0,
      commits: [],
      remoteLink: null,
    }
  }
  const branchResult = await runGit({
    root: props.root,
    args: ['rev-parse', '--abbrev-ref', 'HEAD'],
    allowFailure: true,
  })
  const branch = branchResult.ok ? branchResult.stdout.trim() : ''
  const upstreamResult = await runGit({
    root: props.root,
    args: ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'],
    allowFailure: true,
  })
  const upstream =
    upstreamResult.ok && upstreamResult.stdout.trim()
      ? upstreamResult.stdout.trim()
      : null
  const { remoteLink } = await readRemoteLink({
    root: props.root,
    branch,
    upstream,
  })
  let ahead = 0
  let behind = 0
  if (upstream) {
    const count = await runGit({
      root: props.root,
      args: ['rev-list', '--left-right', '--count', 'HEAD...@{u}'],
      allowFailure: true,
    })
    if (count.ok) {
      const [aheadText, behindText] = count.stdout.trim().split(/\s+/)
      ahead = Number(aheadText) || 0
      behind = Number(behindText) || 0
    }
  }
  const statusResult = await runGit({
    root: props.root,
    args: ['status', '--porcelain=v1', '-z', '--untracked-files=all'],
    allowFailure: true,
  })
  const files = statusResult.ok ? parseFiles(statusResult.stdout) : []
  let commits: SourceControlCommit[] = []
  if (upstream) {
    const log = await runGit({
      root: props.root,
      args: ['log', '--format=%H%x09%h%x09%s%x09%an%x09%at', '@{u}..HEAD'],
      allowFailure: true,
    })
    if (log.ok) {
      commits = log.stdout
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [hash, shortHash, subject, author, timestamp] = line.split('\t')
          return { hash, shortHash, subject, author, timestamp: Number(timestamp) || 0 }
        })
    }
  }
  return {
    isRepo: true,
    branch,
    upstream,
    ahead,
    behind,
    files,
    changedFiles: files.length,
    commits,
    remoteLink,
  }
}

export type SourceControlDiff = {
  path: string
  diff: string
  truncated: boolean
  binary: boolean
  media: ProjectMedia | null
  workingAvailable: boolean
  headAvailable: boolean
}

const fileExists = async (props: { root: string; path: string }): Promise<boolean> => {
  const resolved = await resolveProjectFile(props).catch(() => null)
  if (!resolved) return false
  const info = await stat(resolved.target).catch(() => null)
  return info?.isFile() === true
}

export async function readSourceControlDiff(props: {
  root: string
  path: string
}): Promise<SourceControlDiff> {
  if (!props.path || props.path.includes('\0'))
    throw new Error('Choose a changed file to inspect.')
  const status = await getSourceControlStatus({ root: props.root })
  const file = status.files.find((candidate) => candidate.path === props.path)
  if (!file) throw new Error('That file is not in the current working-tree changes.')
  const diff = file.untracked
    ? await runGit({
        root: props.root,
        args: [
          'diff',
          '--no-color',
          '--no-ext-diff',
          '--no-index',
          '--',
          '/dev/null',
          file.path,
        ],
        allowFailure: true,
      })
    : await runGit({
        root: props.root,
        args: ['diff', '--no-color', '--no-ext-diff', 'HEAD', '--', file.path],
        allowFailure: true,
      })
  const binary = /^(?:Binary files .* differ|GIT binary patch)$/m.test(diff.stdout)
  const media = binary ? (getProjectMedia({ path: file.path }).media ?? null) : null
  const workingAvailable = binary
    ? await fileExists({ root: props.root, path: file.path })
    : false
  const headAvailable =
    binary && !file.untracked
      ? (
          await runGit({
            root: props.root,
            args: ['cat-file', '-e', `HEAD:${file.path}`],
            allowFailure: true,
          })
        ).ok
      : false
  return {
    path: file.path,
    diff: diff.stdout.slice(0, 500_000),
    truncated: diff.stdout.length > 500_000,
    binary,
    media,
    workingAvailable,
    headAvailable,
  }
}

export async function readSourceControlMedia(props: {
  root: string
  path: string
  side: 'working' | 'head'
}): Promise<{ content: Buffer; contentType: string }> {
  const status = await getSourceControlStatus({ root: props.root })
  const file = status.files.find((candidate) => candidate.path === props.path)
  if (!file) throw new Error('That file is not in the current working-tree changes.')
  const media = getProjectMedia({ path: file.path }).media
  if (!media) throw new Error('That file does not have a previewable media type.')
  if (props.side === 'head') {
    if (file.untracked) throw new Error('This file has no previous version.')
    const content = await runGitBuffer({
      root: props.root,
      args: ['show', `HEAD:${file.path}`],
    }).catch(() => {
      throw new Error('This file has no previous version.')
    })
    return { content, contentType: media.contentType }
  }
  const resolved = await resolveProjectFile({
    root: props.root,
    path: props.path,
  }).catch(() => {
    throw new Error('This file is not available in the working tree.')
  })
  const info = await stat(resolved.target).catch(() => null)
  if (!info?.isFile()) throw new Error('This file is not available in the working tree.')
  if (info.size > maxMediaBytes)
    throw new Error('This file is too large to preview (limit 25 MB).')
  return { content: await readFile(resolved.target), contentType: media.contentType }
}

export async function commitSourceControl(props: {
  root: string
  message: string
}): Promise<SourceControlStatus> {
  const message = props.message.trim()
  if (!message) throw new Error('Write a commit message first.')
  if (message.length > 5000)
    throw new Error('Keep the commit message under 5000 characters.')
  const status = await getSourceControlStatus({ root: props.root })
  if (!status.isRepo) throw new Error('This folder is not a Git repository.')
  if (status.changedFiles === 0) throw new Error('There are no changes to commit.')
  await runGit({ root: props.root, args: ['add', '-A'] })
  await runGit({ root: props.root, args: ['commit', '-m', message] })
  return getSourceControlStatus({ root: props.root })
}

export async function pushSourceControl(props: {
  root: string
}): Promise<SourceControlStatus> {
  const status = await getSourceControlStatus({ root: props.root })
  if (!status.isRepo) throw new Error('This folder is not a Git repository.')
  if (!status.upstream) throw new Error('Set an upstream branch before pushing.')
  await runGit({ root: props.root, args: ['push'] })
  return getSourceControlStatus({ root: props.root })
}

export async function listSourceControlBranches(props: {
  root: string
}): Promise<{ current: string; branches: string[] }> {
  const status = await getSourceControlStatus({ root: props.root })
  if (!status.isRepo) throw new Error('This folder is not a Git repository.')
  const result = await runGit({
    root: props.root,
    args: ['branch', '--format=%(refname:short)'],
  })
  return {
    current: status.branch,
    branches: result.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  }
}

const validBranchName = (name: string): boolean =>
  /^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/.test(name) &&
  !name.includes('..') &&
  !name.endsWith('/') &&
  !name.endsWith('.lock')

export async function switchSourceControlBranch(props: {
  root: string
  name: string
  create?: boolean
}): Promise<SourceControlStatus> {
  const name = props.name.trim()
  if (!validBranchName(name)) throw new Error('Use a valid branch name.')
  await runGit({
    root: props.root,
    args: props.create ? ['switch', '-c', name] : ['switch', name],
  })
  return getSourceControlStatus({ root: props.root })
}

export async function discardSourceControlChanges(props: {
  root: string
}): Promise<SourceControlStatus> {
  const status = await getSourceControlStatus({ root: props.root })
  if (!status.isRepo) throw new Error('This folder is not a Git repository.')
  if (status.changedFiles === 0) return status
  await runGit({ root: props.root, args: ['restore', '--staged', '--worktree', '.'] })
  await runGit({ root: props.root, args: ['clean', '-fd'] })
  return getSourceControlStatus({ root: props.root })
}
