import { existsSync } from 'node:fs'
import { join } from 'node:path'

import {
  PERSONAL_ASSISTANT_TYPE_ID,
  type AgentConversation,
} from '../../../../schemas/agentType.schema'
import type { AgentMcpServerSpec } from '../../../../server/agents/agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'
import { listHqProjects } from '../../core/hqProjectId/hqProjectId'

export const HQ_MCP_SERVER_NAME = 'agent-center-hq'

export const HQ_TOOLS_GUIDANCE = [
  'HQ (connected)',
  "- Each project has an HQ: Notion-like pages, a journal and a PostHog analytics dashboard, stored in the project's `hq/` folder and tracked in Git.",
  '- Use the `agent-center-hq` MCP tools to read and write it: `hq_list_projects` first, then name projects by their HQ id. Never edit `hq/` files directly.',
  "- When a job run produces a standup, brief, retro or step-back, also save it with `hq_write_entry`: one entry per project, holding only that project's part. Entries are shared through Git, so leave out secrets and private email content.",
  '- To visualize analytics, try a HogQL query with `hq_run_query`, save it with `hq_save_chart`, then `hq_add_to_dashboard` or embed it in a page with a fenced `hq-chart` block holding the chart id.',
].join('\n')

function hqServerArgs(props: { home: string; execPath: string }): {
  command: string
  args: string[]
} | null {
  const bundled = join(props.home, 'desktop', '.build', 'hqMcp.cjs')
  if (existsSync(bundled)) return { command: props.execPath, args: [bundled] }
  const tsxCli = join(props.home, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  const source = join(props.home, 'src', 'mcp', 'hqServer.ts')
  if (existsSync(tsxCli) && existsSync(source))
    return { command: props.execPath, args: [tsxCli, source] }
  return null
}

/** Attaches the HQ tools to Personal Assistant conversations. */
export async function resolveHqCapability(props: {
  conversation: AgentConversation
  env?: NodeJS.ProcessEnv
  execPath?: string
}): Promise<{ server: AgentMcpServerSpec | null; guidance: string | null }> {
  if (props.conversation.typeId !== PERSONAL_ASSISTANT_TYPE_ID)
    return { server: null, guidance: null }
  const env = props.env ?? process.env
  const projectsFile = env.AGENT_CENTER_PROJECTS_FILE?.trim()
  if (!projectsFile) return { server: null, guidance: null }
  const launch = hqServerArgs({
    home: env.AGENT_CENTER_HOME ?? process.cwd(),
    execPath: props.execPath ?? process.execPath,
  })
  if (!launch) return { server: null, guidance: null }
  return {
    server: {
      name: HQ_MCP_SERVER_NAME,
      command: launch.command,
      args: launch.args,
      env: { ELECTRON_RUN_AS_NODE: '1', AGENT_CENTER_PROJECTS_FILE: projectsFile },
    },
    guidance: HQ_TOOLS_GUIDANCE,
  }
}

/** What a conversation about one project's HQ (or one of its pages) is about. */
export function hqSubjectGuidance(props: {
  subject: { projectId: string; pageId?: string }
  env?: NodeJS.ProcessEnv
}): { guidance: string } {
  const env = props.env ?? process.env
  const projectsFile = env.AGENT_CENTER_PROJECTS_FILE?.trim()
  const project = projectsFile
    ? listHqProjects({ projectsFile }).projects.find(
        (item) => item.id === props.subject.projectId,
      )
    : undefined
  const name = project ? `"${project.name}"` : 'a project'
  return {
    guidance: [
      `This conversation is about the HQ of ${name} (HQ project id \`${props.subject.projectId}\`).`,
      props.subject.pageId
        ? `The person asked from the HQ page \`${props.subject.pageId}\`. Read it with \`hq_read_page\` before you answer.`
        : 'Look at its pages, journal and analytics with the HQ tools as the question needs.',
    ].join(' '),
  }
}
