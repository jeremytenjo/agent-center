import { readAgentModelSettings } from '../agents/agentModelSettings/agentModelSettings'
import { runModelPrompt } from '../agents/runModelPrompt/runModelPrompt'

import { promotionDiff } from '../git/previewPromotion/previewPromotion'
import { findAgentCenterRepository } from '../repositories/selfProject/selfProject'
import {
  getSourceControlStatus,
  readSourceControlDiff,
  type SourceControlFile,
} from './sourceControl'

const TOTAL_DIFF_BUDGET = 36_000
const PER_FILE_DIFF_LIMIT = 3_000
const MAX_DIFF_FILES = 20

const LOW_SIGNAL_PATTERNS = [
  /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|Gemfile\.lock|poetry\.lock|composer\.lock)$/i,
  /(?:^|\/)[^/]+\.lock$/i,
  /\.min\.(?:js|mjs|cjs|css)$/i,
  /\.(?:map|snap)$/i,
]

const PREAMBLE_LINE =
  /^(?:here(?:'s| is)(?: the| a| your)?|suggested)?\s*(?:git\s+)?commit\s+message\s*:?\s*$/i

export function isLowSignalDiffFile(path: string): boolean {
  return LOW_SIGNAL_PATTERNS.some((pattern) => pattern.test(path))
}

/**
 * Picks up to `MAX_DIFF_FILES` files to read diffs for, putting code changes
 * ahead of docs/content and excluding lockfiles/generated files unless they are
 * the only changed files.
 */
export function selectDiffFiles(files: SourceControlFile[]): SourceControlFile[] {
  const signal = files.filter((file) => !isLowSignalDiffFile(file.path))
  const pool = signal.length > 0 ? signal : files
  const priority = (path: string): number => {
    if (isLowSignalDiffFile(path)) return 2
    if (/^(?:content|docs)\//i.test(path)) return 1
    return 0
  }
  return [...pool]
    .sort((a, b) => priority(a.path) - priority(b.path))
    .slice(0, MAX_DIFF_FILES)
}

/** Counts added and removed lines in a unified diff. */
export function countDiffLines(diff: string): { additions: number; deletions: number } {
  let additions = 0
  let deletions = 0
  for (const line of diff.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) additions += 1
    else if (line.startsWith('-') && !line.startsWith('---')) deletions += 1
  }
  return { additions, deletions }
}

const promptFor = async (props: {
  root: string
  promotion?: unknown
}): Promise<string> => {
  if (props.promotion !== undefined)
    return formatPrompt(
      await promotionDiff({ repo: props.root, request: props.promotion }),
    )
  const status = await getSourceControlStatus({ root: props.root })
  if (!status.isRepo) throw new Error('This folder is not a Git repository.')
  if (status.changedFiles === 0) throw new Error('There are no changes to describe.')

  const selected = selectDiffFiles(status.files)
  const stats = new Map<string, { additions: number; deletions: number }>()
  const chunks: string[] = []
  let remaining = TOTAL_DIFF_BUDGET

  for (const file of selected) {
    if (remaining <= 0) break
    const result = await readSourceControlDiff({
      root: props.root,
      path: file.path,
    }).catch(() => null)
    if (!result) continue
    const counts = countDiffLines(result.diff)
    stats.set(file.path, counts)
    const header = `### ${file.path} (+${counts.additions}/-${counts.deletions})\n`
    const bodyLimit = Math.min(
      PER_FILE_DIFF_LIMIT,
      Math.max(0, remaining - header.length),
    )
    if (bodyLimit <= 0) break
    const truncated = result.diff.length > bodyLimit
    const body = truncated
      ? `${result.diff.slice(0, bodyLimit)}\n... (truncated)`
      : result.diff
    const chunk = `${header}${body}`
    chunks.push(chunk)
    remaining -= chunk.length
  }

  const fileSummaries = status.files.map((file) => {
    const counts = stats.get(file.path)
    if (counts) return `${file.path} (+${counts.additions}/-${counts.deletions})`
    return file.status ? `${file.path} [${file.status}]` : file.path
  })

  return formatPrompt({
    branch: status.branch,
    files: fileSummaries,
    diff: chunks.join('\n\n'),
    recentCommits: status.commits.slice(0, 5).map((commit) => commit.subject),
  })
}

export function formatPrompt(props: {
  branch: string
  files: string[]
  diff: string
  recentCommits?: string[]
}) {
  const lines = [
    'Write a git commit message for the current working tree.',
    'Return exactly one Conventional Commits subject line, max 72 characters, imperative mood.',
    'Do not include a body, quotes, markdown, or explanation.',
    `Branch: ${props.branch}`,
    `Changed files (${props.files.length}): ${props.files.join(', ')}`,
  ]
  if (props.recentCommits?.length) {
    lines.push('Recent commits:')
    for (const subject of props.recentCommits) lines.push(`- ${subject}`)
  }
  lines.push('', 'Diff:', props.diff)
  return lines.join('\n')
}

export const cleanCommitMessage = (text: string): string => {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('```'))
  const candidate =
    lines.find(
      (line, index) => !(PREAMBLE_LINE.test(line) && index < lines.length - 1),
    ) ?? ''
  const cleaned = candidate
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(
      /^(?:here(?:'s| is)(?: the| a| your)?\s+)?(?:git\s+)?commit message:\s*/i,
      '',
    )
    .replace(/^[-*]\s*/, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim()
  if (!cleaned) throw new Error('The model returned an empty commit message.')
  return cleaned.slice(0, 200)
}

export async function generateSourceControlMessage(props: {
  root: string
  settingsRoot?: string
  promotion?: unknown
}): Promise<{ message: string }> {
  const { settings } = await readAgentModelSettings({
    root: props.settingsRoot ?? props.root,
  })
  const { text } = await runModelPrompt({
    root: props.root,
    ...(props.settingsRoot ? { settingsRoot: props.settingsRoot } : {}),
    modelId: settings.commitMessageModelId ?? settings.defaultModelId,
    effort: settings.commitMessageEffort ?? '',
    prompt: () => promptFor(props),
    missingModelMessage:
      'Choose an enabled commit message model in AI Providers settings.',
  })
  return { message: cleanCommitMessage(text) }
}

export async function generatePromotionMessage(props: {
  hostHome: string
  request: unknown
}) {
  const { repo } = await findAgentCenterRepository({ hostHome: props.hostHome })
  if (!repo) throw new Error('Agent Center checkout unavailable.')
  return generateSourceControlMessage({ root: repo, promotion: props.request ?? null })
}
