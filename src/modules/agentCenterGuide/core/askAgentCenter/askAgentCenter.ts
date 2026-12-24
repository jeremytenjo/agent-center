import type { AgentModelSettings } from '../../../../schemas/agentModel.schema'
import {
  agentModelRuntimeError,
  createAgentModelConnection,
  readAgentModelSettings,
} from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { normalizeSettings } from '../../../../core/agents/agentModelSettings/agentModelSettingsStore/agentModelSettingsStore'
import { runClaudePrompt } from '../../../../core/agents/runClaudePrompt/runClaudePrompt'

/** The tools the answering agent gets: it reads code and never changes it. */
export const GUIDE_READ_ONLY_TOOLS = ['Read', 'Grep', 'Glob']

const GUIDE_TIMEOUT_MS = 8 * 60_000

const GUIDE_SYSTEM_PROMPT = [
  'You answer questions about Agent Center for an agent working in another project.',
  'Your working directory is the Agent Center source code of the build the person is running. It is the only source of truth: answer from what the code does now, and read the code before you answer.',
  "The asking project's root is also readable. Read its agent-center.config.ts and files when the question is about how Agent Center applies to that project.",
  'You are read-only. Never suggest that you changed anything.',
  'Answer for a project agent, not an Agent Center developer: what the feature does, which project files and front matter it reads or writes, which agent-center.config.ts keys apply, what the person does in the app, and what an agent in the project can do itself.',
  'Cite the Agent Center source files you relied on as paths relative to the Agent Center root. Say plainly when the code does not support something.',
  'Keep the answer short and concrete. Do not describe how Agent Center is built internally unless the question asks.',
].join('\n')

/**
 * The model and effort chosen in AI Providers > Defaults (Haiku at medium
 * unless the person chose otherwise). Only a Claude model can answer.
 */
export function guideModel(props: { settings: AgentModelSettings }): {
  model: AgentModelSettings['models'][number] | null
  effort: string
} {
  const settings = normalizeSettings({ settings: props.settings })
  const model = settings.models.find(
    (candidate) =>
      candidate.id === settings.guideModelId &&
      candidate.enabled &&
      candidate.runtime === 'claude',
  )
  return { model: model ?? null, effort: settings.guideEffort ?? 'medium' }
}

export function guideClaudeArgs(props: { projectRoot: string }): { args: string[] } {
  const tools = GUIDE_READ_ONLY_TOOLS.join(',')
  return {
    args: [
      '--restricted',
      '--tools',
      tools,
      '--allowedTools',
      tools,
      '--strict-mcp-config',
      '--mcp-config',
      '{"mcpServers":{}}',
      '--no-chrome',
      '--disable-slash-commands',
      '--no-session-persistence',
      '--settings',
      '{"disableAllHooks":true,"autoMemoryEnabled":false}',
      '--add-dir',
      props.projectRoot,
      '--append-system-prompt',
      GUIDE_SYSTEM_PROMPT,
    ],
  }
}

export function guidePrompt(props: { question: string; projectRoot: string }): {
  prompt: string
} {
  return {
    prompt: [
      `Asking project root: ${props.projectRoot}`,
      '',
      'Question:',
      props.question.trim(),
    ].join('\n'),
  }
}

/**
 * Answers a question about Agent Center by running a read-only Claude Code
 * agent in the Agent Center source the person runs, so every answer comes
 * from the current code rather than separate documentation.
 */
export async function askAgentCenter(props: {
  question: string
  /** The Agent Center source checkout or host snapshot (`AGENT_CENTER_HOME`). */
  home: string
  /** The project that asked; its model settings pick the account. */
  projectRoot: string
  run?: typeof runClaudePrompt
}): Promise<{ answer: string; model: string }> {
  const question = props.question.trim()
  if (!question) throw new Error('Ask a question about Agent Center.')
  const { settings } = await readAgentModelSettings({ root: props.projectRoot })
  const { model, effort } = guideModel({ settings })
  if (!model)
    throw new Error(
      'Asking Agent Center needs a Claude Code model. Connect Claude in AI Providers.',
    )
  const readiness = agentModelRuntimeError({ model })
  if (readiness) throw new Error(readiness)
  const run = props.run ?? runClaudePrompt
  const result = await run({
    root: props.home,
    model: model.model,
    effort,
    connection: createAgentModelConnection({ model }),
    prompt: guidePrompt({ question, projectRoot: props.projectRoot }).prompt,
    args: guideClaudeArgs({ projectRoot: props.projectRoot }).args,
    timeoutMs: GUIDE_TIMEOUT_MS,
  })
  return { answer: result.text, model: model.model }
}
