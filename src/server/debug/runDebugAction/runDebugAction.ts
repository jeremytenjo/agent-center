import { AgentCenterError, ERROR_CODES } from '../../../core/errors/AgentCenterError'
import { restartRuntimeSupervisor } from '../../agents/runtimeRecovery/supervisor'
import type { RouteContext } from '../../api/routeContext/routeContext'
import { syncEmailNotifications } from '../../../modules/email/core/emailNotifications/emailNotifications'
import type { DebugAction } from '../../../schemas/debug.schema'

const invalid = (message: string) =>
  new AgentCenterError({ code: ERROR_CODES.invalidArguments, message })

/** Calls the same runtime and workspace services used by the normal controls. */
export async function runDebugAction(props: {
  context: RouteContext
  action: DebugAction
  id: string
}): Promise<{ ok: true }> {
  const { context, action, id } = props
  if (action === 'restart-runtime') {
    await restartRuntimeSupervisor({ root: context.options.root })
  } else if (action === 'stop-agent') {
    if (!/^[a-zA-Z0-9-]+$/.test(id)) throw invalid('Invalid agent ID.')
    await context.conversationRunner.stop({ conversationId: id })
  } else if (action === 'stop-feature-agent') {
    const match = /^([a-z0-9-]+)\/(agent-[a-z0-9-]+)$/.exec(id)
    if (!match) throw invalid('Invalid feature agent ID.')
    await context.runner.stopAgent({ featureId: match[1], agentId: match[2] })
  } else if (action === 'terminate-terminal') {
    const processes = context.options.terminalLifecycle?.processes
    if (!processes) throw invalid('Terminal processes are unavailable.')
    await processes.terminate({ sessionId: id })
  } else if (action === 'sync-email') {
    if (
      context.options.root !== process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT &&
      !context.homeGlobalScope
    )
      throw invalid('Choose the global workspace to sync email.')
    const result = await syncEmailNotifications({ root: context.options.root })
    if (result.errors.length)
      throw invalid(
        result.errors
          .map((error) => `${error.accountLabel}: ${error.message}`)
          .join('\n')
          .slice(0, 1500),
      )
  } else if (action === 'run-job') {
    // The manual-run route validates installed jobs and creates the run through
    // the same path as Personal Assistant. No scheduler or host token is used.
    if (
      !/^[a-z0-9-]+$/.test(id) ||
      (context.options.root !== process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT &&
        !context.homeGlobalScope)
    )
      throw invalid('Choose a Personal Assistant job.')
    const port = context.request.socket.localPort
    if (!port) throw invalid('The local job server is unavailable.')
    const response = await fetch(`http://127.0.0.1:${port}/api/jobs/${id}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(30_000),
      redirect: 'error',
    })
    if (!response.ok)
      throw invalid(
        (await response.json().catch(() => null))?.error?.message ??
          'The job could not start.',
      )
  } else {
    const workspace = await context.workspaces.resolve(id)
    if (workspace.main)
      throw invalid('Main is managed by its project development command.')
    if (action === 'stop-server' || action === 'restart-server')
      await context.devServers.stop(workspace.id)
    if (action === 'start-server' || action === 'restart-server')
      await context.devServers.start({
        workspaceId: workspace.id,
        root: workspace.path,
        name: workspace.name,
      })
  }
  return { ok: true }
}
