import { readAgentModelSettings } from '../agents/agentModelSettings/agentModelSettings'
import { runModelPrompt } from '../agents/runModelPrompt/runModelPrompt'

import { promotionDiff } from '../git/previewPromotion/previewPromotion'
import { findAgentCenterRepository } from '../repositories/selfProject/selfProject'
import { getSourceControlStatus, readSourceControlDiff } from './sourceControl'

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
  const chunks: string[] = []
  let remaining = 36_000
  for (const file of status.files.slice(0, 20)) {
    if (remaining <= 0) break
    const result = await readSourceControlDiff({
      root: props.root,
      path: file.path,
    }).catch(() => null)
    if (!result) continue
    const chunk = `### ${file.path}\n${result.diff}`.slice(0, remaining)
    chunks.push(chunk)
    remaining -= chunk.length
  }
  return formatPrompt({
    branch: status.branch,
    files: status.files.map((file) => file.path),
    diff: chunks.join('\n\n'),
  })
}

function formatPrompt(props: { branch: string; files: string[]; diff: string }) {
  return [
    'Write a git commit message for the current working tree.',
    'Return exactly one Conventional Commits subject line, max 72 characters, imperative mood.',
    'Do not include a body, quotes, markdown, or explanation.',
    `Branch: ${props.branch}`,
    `Changed files: ${props.files.join(', ')}`,
    '',
    'Diff:',
    props.diff,
  ].join('\n')
}

const cleanMessage = (text: string): string => {
  const first =
    text
      .split('\n')
      .map((line) => line.trim())
      .find(Boolean) ?? ''
  const cleaned = first
    .replace(/^```.*$/g, '')
    .replace(/^```$/g, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/^commit message:\s*/i, '')
    .replace(/^[-*]\s*/, '')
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
  return { message: cleanMessage(text) }
}

export async function generatePromotionMessage(props: {
  hostHome: string
  request: unknown
}) {
  const { repo } = await findAgentCenterRepository({ hostHome: props.hostHome })
  if (!repo) throw new Error('Agent Center checkout unavailable.')
  return generateSourceControlMessage({ root: repo, promotion: props.request ?? null })
}
