import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'

import { resolveRepositoryRoot } from '../../core/repositories/featureRepository/resolveRepositoryRoot/resolveRepositoryRoot'
import { resolveWorktreeRoot } from '../../core/repositories/resolveWorktreeRoot/resolveWorktreeRoot'
import { registerDecisionTools } from '../tools/decisionTools'
import { registerMutationTools } from '../tools/mutationTools'
import { registerReadTools } from '../tools/readTools'

export async function createFeatureManagerServer(props: {
  root?: string
  cwd?: string
  featureId?: string
}): Promise<{
  server: McpServer
  root: string
  featuresRoot: string
}> {
  const repository = await resolveRepositoryRoot({
    cwd: props.cwd ?? process.cwd(),
    ...(props.root ? { root: props.root } : {}),
  })

  if (props.featureId) {
    const bound = process.env.FM_FEATURE_ID?.trim()
    if (bound && bound !== props.featureId) {
      throw new Error(
        `This MCP server is already scoped to feature "${bound}" and cannot serve "${props.featureId}".`,
      )
    }
    process.env.FM_FEATURE_ID = props.featureId
  }

  const server = new McpServer(
    { name: 'feature-manager', version: '0.1.0' },
    {
      instructions:
        'Feature Manager is the authoritative feature model. Read feature_approval_get and decision_dossier before changing decisions. Propose decisions as drafts with decision_propose or decision_supersede; drafts do not change the plan. A human accepts drafts. Approval mutations are intentionally not exposed: only a human can approve plans, rubrics, or decisions.',
      maxToolInputElements: 20_000,
    },
  )

  const worktreeRoot = resolveWorktreeRoot({
    root: repository.root,
    cwd: props.cwd ?? process.cwd(),
  })

  registerReadTools({ server, root: repository.root })
  registerDecisionTools({ server, root: repository.root })
  registerMutationTools({
    server,
    root: repository.root,
    ...(worktreeRoot ? { worktreeRoot } : {}),
  })

  return { server, root: repository.root, featuresRoot: repository.featuresRoot }
}
