import { statfs } from 'node:fs/promises'
import { basename } from 'node:path'
import os from 'node:os'

import { listRegisteredDebugServers } from '../../../core/runtime/debugServerRegistry/debugServerRegistry'
import { readDebugLogs } from '../readDebugLogs/readDebugLogs'

import { readProcessUsage } from '../readProcessUsage/readProcessUsage'

import type { DebugRow, DebugSection, DebugView } from '../../../schemas/debug.schema'
import type { RouteContext } from '../../api/routeContext/routeContext'
import { field, duration, bytes } from './debugViewFormat/debugViewFormat'
import { servers, terminals, network } from './debugProcessSections/debugProcessSections'
import { agents, jobs } from './debugAgentSections/debugAgentSections'
import { database, worktrees, updates } from './debugStorageSections/debugStorageSections'

async function overview(context: RouteContext): Promise<DebugRow[]> {
  const [disk, terminal, conversations, inventory, usage] = await Promise.all([
    statfs(context.options.root).catch(() => null),
    context.options.terminalLifecycle?.processes?.list() ?? [],
    context.conversationSummaries.list(),
    listRegisteredDebugServers(),
    readProcessUsage(),
  ])
  const host = usage.processes.get(process.ppid)
  const total = os.totalmem()
  const free = os.freemem()
  const servers = context.devServers.views()
  return [
    {
      id: 'host',
      title: 'Machine',
      status: 'Online',
      tone: 'good',
      fields: [
        field('Platform', `${os.platform()} ${os.release()}`),
        field('Uptime', duration(os.uptime())),
        field(
          'CPU load (1 minute)',
          `${os.loadavg()[0].toFixed(2)} / ${os.cpus().length} cores`,
        ),
        field('Memory used', `${bytes(total - free)} / ${bytes(total)}`),
        field(
          'Disk available',
          disk
            ? `${bytes(disk.bavail * disk.bsize)} / ${bytes(disk.blocks * disk.bsize)}`
            : 'Unavailable',
        ),
      ],
    },
    {
      id: 'server',
      title: 'Agent Center API',
      status: 'Responding',
      tone: 'good',
      fields: [
        field('PID', process.pid),
        field('Server uptime', duration(process.uptime())),
        field('Host process uptime', host?.elapsed ?? 'Unavailable'),
        field('Host process CPU', host ? `${host.cpu.toFixed(1)}%` : 'Unavailable'),
        field('Host process memory', host ? bytes(host.memory) : 'Unavailable'),
        field('Running project servers', inventory.servers.length),
        field('Memory (RSS)', bytes(process.memoryUsage().rss)),
        field('Event streams', context.clients.size),
        field('Node', process.versions.node),
      ],
    },
    {
      id: 'services',
      title: 'Project services',
      fields: [
        field(
          'Development servers running',
          servers.filter((server) => server.status === 'running').length,
        ),
        field(
          'Development server errors',
          servers.filter((server) => server.status === 'error').length,
        ),
        field(
          'Agents working',
          conversations.summaries.filter((agent) => agent.workingSince).length,
        ),
        field(
          'Agent errors',
          conversations.summaries.filter((agent) => agent.lastError).length,
        ),
        field(
          'Terminal processes',
          terminal.filter((process) => process.status !== 'terminated').length,
        ),
      ],
    },
  ]
}

/** All diagnostics are scoped to the server's configured project or its installation metadata. */
export async function readDebugView(props: {
  context: RouteContext
  section: DebugSection
}): Promise<{ view: DebugView }> {
  const { context, section } = props
  const readers: Record<DebugSection, () => Promise<DebugRow[]>> = {
    overview: () => overview(context),
    'project-servers': () => servers(context),
    'agent-processes': () => agents(context),
    'terminal-processes': () => terminals(context),
    'background-jobs': () => jobs(context),
    network: () => network(context),
    database: () => database(context),
    logs: async () => [],
    worktrees: () => worktrees(context),
    'app-updates': updates,
  }
  return {
    view: {
      section,
      project: basename(context.options.root),
      sampledAt: new Date().toISOString(),
      rows: await readers[section](),
      ...(section === 'logs' ? await readDebugLogs({ context }) : {}),
    },
  }
}
