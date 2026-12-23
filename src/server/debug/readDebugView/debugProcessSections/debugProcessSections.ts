import type { RouteContext } from '../../../api/routeContext/routeContext'
import type { DebugRow } from '../../../../schemas/debug.schema'
import {
  localPortOf,
  readPortOwnership,
} from '../../../../core/repositories/portOwner/portOwner'
import { listRegisteredDebugServers } from '../../../../core/runtime/debugServerRegistry/debugServerRegistry'
import {
  field,
  duration,
  cleanLog,
  timestamp,
  bytes,
  globalRoot,
} from '../debugViewFormat/debugViewFormat'
import {
  readProcessUsage,
  processTreeUsage,
} from '../../readProcessUsage/readProcessUsage'
import { phoneGatewayPort } from '../../../../modules/phoneAccess/core/phoneGatewayPort/phoneGatewayPort'
import { readTailscale } from '../../../../../desktop/phoneGateway/tailscale/tailscale'
import {
  readPhoneAccessSettings,
  phoneAccessFiles,
} from '../../../../../desktop/phoneGateway/phoneAccessSettingsFile/phoneAccessSettingsFile'
import { createPhoneDevices } from '../../../../modules/phoneAccess/server/phoneDevices/phoneDevices'

export async function servers(context: RouteContext): Promise<DebugRow[]> {
  const baseUrl = await context.mainPreviewUrl()
  const start = performance.now()
  const { port } = localPortOf({ url: baseUrl })
  const ownership = port
    ? await readPortOwnership({ root: context.options.root, port })
    : null
  const mainOnline = port
    ? await fetch(baseUrl, {
        signal: AbortSignal.timeout(1500),
        redirect: 'manual',
      }).then(
        () => true,
        () => false,
      )
    : false
  const { servers: registered } = await listRegisteredDebugServers()
  const views = context.devServers.views()
  const workspaces = await context.workspaces.list().catch(() => [])
  return [
    {
      id: 'main',
      title: 'Main development server',
      status:
        ownership?.listening && ownership.owner && !ownership.sameProject
          ? 'Port conflict'
          : mainOnline
            ? 'Responding'
            : 'Offline',
      tone:
        ownership?.listening && ownership.owner && !ownership.sameProject
          ? 'bad'
          : mainOnline
            ? 'good'
            : 'neutral',
      fields: [
        field('Address', baseUrl),
        field('Port', port ?? '—'),
        field('Port owner', ownership?.owner?.name ?? '—'),
        field(
          'Response time',
          mainOnline ? `${Math.round(performance.now() - start)} ms` : 'Unavailable',
        ),
      ],
      detail: 'Main is managed by the project’s own development command.',
    },
    ...registered.map((server): DebugRow => ({
      id: `api:${server.id}`,
      title: `${server.name} API`,
      status: 'Running',
      tone: 'good',
      fields: [
        field('Port', server.port),
        field('PID', server.pid),
        field('Uptime', duration((Date.now() - Date.parse(server.startedAt)) / 1000)),
      ],
    })),
    ...workspaces
      .filter((workspace) => !workspace.main)
      .map((workspace): DebugRow => {
        const view = views.find((server) => server.workspaceId === workspace.id)
        const running = view?.status === 'running' || view?.status === 'starting'
        return {
          id: workspace.id,
          title: workspace.name,
          status: view?.status ?? 'stopped',
          tone:
            view?.status === 'running'
              ? 'good'
              : view?.status === 'error'
                ? 'bad'
                : 'neutral',
          fields: [
            field('Port', view?.port ?? '—'),
            field('Address', view?.url ?? '—'),
            field(
              'Uptime',
              view?.startedAt && running
                ? duration((Date.now() - view.startedAt) / 1000)
                : '—',
            ),
          ],
          ...(view?.message ? { detail: cleanLog(view.message) } : {}),
          actions: running ? ['stop-server', 'restart-server'] : ['start-server'],
        }
      }),
  ]
}

export async function terminals(context: RouteContext): Promise<DebugRow[]> {
  const terminal = context.options.terminalLifecycle?.processes
  if (!terminal)
    return [
      {
        id: 'terminal-unavailable',
        title: 'Terminal control',
        status: 'Unavailable',
        tone: 'neutral',
        fields: [],
      },
    ]
  const [processes, { processes: usage }] = await Promise.all([
    terminal.list(),
    readProcessUsage(),
  ])
  return processes.map((process): DebugRow => {
    const resources =
      process.pid && process.status !== 'terminated'
        ? processTreeUsage({ pid: process.pid, processes: usage })
        : null
    return {
      id: process.id,
      title: process.title,
      status: process.status,
      tone:
        process.status === 'running'
          ? 'good'
          : process.status === 'terminated'
            ? 'bad'
            : 'neutral',
      fields: [
        field('Kind', process.kind),
        field('Workspace', process.workspaceName),
        field('PID', process.pid ?? '—'),
        field('Clients', process.clients),
        field('Started', timestamp(process.startedAt)),
        ...(process.terminatedAt ? [field('Terminated', process.terminatedAt)] : []),
        field('CPU', resources ? `${resources.cpu.toFixed(1)}%` : '—'),
        field('Memory (RSS)', resources ? bytes(resources.memory) : '—'),
      ],
      actions: process.status === 'terminated' ? [] : ['terminate-terminal'],
    }
  })
}

export async function network(context: RouteContext): Promise<DebugRow[]> {
  const root = globalRoot(context)
  const { port } = phoneGatewayPort({ env: process.env })
  const started = performance.now()
  const [tailscale, gateway] = await Promise.all([
    readTailscale(),
    port
      ? fetch(`http://127.0.0.1:${port}/gateway/session`, {
          signal: AbortSignal.timeout(1500),
          redirect: 'error',
        })
          .then(async (response) => {
            const body = await response.json()
            return response.ok && typeof body.paired === 'boolean'
              ? Math.round(performance.now() - started)
              : null
          })
          .catch(() => null)
      : Promise.resolve(null),
  ])
  const { settings } = readPhoneAccessSettings({ root })
  const { devices } = createPhoneDevices({
    file: phoneAccessFiles({ root }).devices,
  }).list()
  return [
    {
      id: 'tailscale',
      title: 'Tailscale',
      status: tailscale.state,
      tone:
        tailscale.state === 'running'
          ? 'good'
          : tailscale.state === 'error'
            ? 'bad'
            : 'neutral',
      fields: [
        field('Phone access', settings.enabled ? 'Enabled' : 'Disabled'),
        field('HTTPS address', tailscale.url ?? '—'),
        field('Gateway', gateway !== null ? 'Responding' : 'Offline'),
        field('Gateway response time', gateway !== null ? `${gateway} ms` : '—'),
        field('Paired devices', devices.length),
        field('Open API event streams', context.clients.size),
      ],
      ...(tailscale.message ? { detail: cleanLog(tailscale.message) } : {}),
    },
    ...devices.map((device): DebugRow => ({
      id: device.id,
      title: device.name,
      fields: [
        field('Paired', device.createdAt),
        field('Last seen', timestamp(device.lastSeenAt)),
        field('Notifications', device.push ? 'Enabled' : 'Disabled'),
      ],
    })),
  ]
}
