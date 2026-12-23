import { execFile } from 'node:child_process'
import { readdir, stat, statfs } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import os from 'node:os'
import { inspectDatabase } from '../../../core/database/inspectDatabase/inspectDatabase'
import { resolveDatabasePath } from '../../../core/database/resolveDatabasePath/resolveDatabasePath'
import { resolveUserDataDirectory } from '../../../core/storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { listRegisteredDebugServers } from '../../../core/runtime/debugServerRegistry/debugServerRegistry'
import { readDebugLogs } from '../readDebugLogs/readDebugLogs'
import { readAgentRunStatus } from '../readAgentRunStatus/readAgentRunStatus'
import { readProcessUsage, processTreeUsage } from '../readProcessUsage/readProcessUsage'
import {
  localPortOf,
  readPortOwnership,
} from '../../../core/repositories/portOwner/portOwner'
import { listFeatureEntries } from '../../../core/features/listFeatures/listFeatures'
import { readFeatureAgents } from '../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { listEmailAccounts } from '../../../modules/email/core/emailAccounts/emailAccounts'
import { listEmailNotifications } from '../../../modules/email/core/emailNotifications/emailNotifications'
import { readEmailSyncStatus } from '../../../modules/email/core/emailSyncStatus/emailSyncStatus'
import { redactActivityText } from '../../../core/activity/conversationContext/conversationContext'
import { runGit } from '../../../core/git/runGit/runGit'
import { listJobSummaries } from '../../../modules/jobs/core/jobViews/jobViews'
import { readJobState } from '../../../modules/jobs/core/jobState/jobState'
import { readHostState } from '../../../../desktop/hostSnapshot/hostSnapshot'
import {
  readUpdateHistory,
  readUpdateLog,
} from '../../../../desktop/hostUpdateLog/hostUpdateLog'
import { readTailscale } from '../../../../desktop/phoneGateway/tailscale/tailscale'
import {
  phoneAccessFiles,
  readPhoneAccessSettings,
} from '../../../../desktop/phoneGateway/phoneAccessSettingsFile/phoneAccessSettingsFile'
import { phoneGatewayPort } from '../../../modules/phoneAccess/core/phoneGatewayPort/phoneGatewayPort'
import { createPhoneDevices } from '../../../modules/phoneAccess/server/phoneDevices/phoneDevices'
import type { DebugRow, DebugSection, DebugView } from '../../../schemas/debug.schema'
import type { RouteContext } from '../../api/routeContext/routeContext'

const bytes = (size: number): string => {
  if (size < 1024) return `${size} B`
  if (size < 1024 ** 2) return `${(size / 1024).toFixed(1)} KB`
  if (size < 1024 ** 3) return `${(size / 1024 ** 2).toFixed(1)} MB`
  return `${(size / 1024 ** 3).toFixed(1)} GB`
}
const duration = (seconds: number): string => {
  const rounded = Math.max(0, Math.floor(seconds))
  const days = Math.floor(rounded / 86400)
  const hours = Math.floor((rounded % 86400) / 3600)
  const minutes = Math.floor((rounded % 3600) / 60)
  return days
    ? `${days}d ${hours}h`
    : hours
      ? `${hours}h ${minutes}m`
      : `${minutes}m ${rounded % 60}s`
}
const field = (label: string, value: string | number) => ({ label, value: String(value) })
const timestamp = (value?: string | null): string => value ?? '—'
const globalRoot = (context: RouteContext): string =>
  process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT || context.options.root
const userData = (): string => resolveUserDataDirectory({}).userDataDirectory
const cleanLog = (message: string): string =>
  redactActivityText({ text: message }).text.slice(0, 2000)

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

async function servers(context: RouteContext): Promise<DebugRow[]> {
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

async function agents(context: RouteContext): Promise<DebugRow[]> {
  const [{ summaries }, { entries }] = await Promise.all([
    context.conversationSummaries.list(),
    listFeatureEntries({ root: context.options.root }),
  ])
  const featureRows = await Promise.all(
    entries.flatMap(({ bundle, summary }) =>
      readFeatureAgents({ state: bundle.state })
        .agents.filter((agent) => agent.workingSince || agent.lastError)
        .map(async (agent): Promise<DebugRow> => {
          const run = await readAgentRunStatus({
            root: context.options.root,
            featureId: summary.id,
            agentId: agent.id,
            workingSince: agent.workingSince,
          })
          return {
            id: `${summary.id}/${agent.id}`,
            title: `${summary.title} · ${agent.name}`,
            status: run.status,
            tone: run.tone,
            fields: [
              field('Agent type', 'Feature Agent'),
              field('Model', agent.modelId),
              field('Runtime PID', run.ownerPid ?? '—'),
              field(
                'Running for',
                agent.workingSince
                  ? duration((Date.now() - Date.parse(agent.workingSince)) / 1000)
                  : '—',
              ),
              field('Last activity', timestamp(agent.lastActivityAt)),
            ],
            ...(agent.lastError ? { detail: cleanLog(agent.lastError) } : {}),
            actions: agent.workingSince ? ['stop-feature-agent'] : [],
          }
        }),
    ),
  )
  const rows = await Promise.all(
    summaries
      .filter((agent) => agent.workingSince || agent.lastError)
      .slice(0, 150)
      .map(async (agent): Promise<DebugRow> => {
        const run = await readAgentRunStatus({
          root: context.options.root,
          featureId: '@conversation',
          agentId: agent.id,
          workingSince: agent.workingSince,
        })
        return {
          id: agent.id,
          title: agent.title || agent.typeName,
          status: run.status,
          tone: run.tone,
          fields: [
            field('Agent type', agent.typeName),
            field('Model', agent.modelId),
            field('Runtime PID', run.ownerPid ?? '—'),
            field(
              'Running for',
              agent.workingSince
                ? duration((Date.now() - Date.parse(agent.workingSince)) / 1000)
                : '—',
            ),
            field('Last activity', timestamp(agent.lastActivityAt)),
          ],
          ...(agent.lastError ? { detail: cleanLog(agent.lastError) } : {}),
          actions: agent.workingSince ? ['stop-agent'] : [],
        }
      }),
  )
  return [
    {
      id: 'runtime',
      title: 'Agent runtime supervisor',
      fields: [
        field(
          'Working',
          summaries.filter((agent) => agent.workingSince).length +
            featureRows.filter((row) => row.status === 'Working').length,
        ),
        field('Recent errors', summaries.filter((agent) => agent.lastError).length),
      ],
      actions: ['restart-runtime'],
    },
    ...rows,
    ...featureRows,
  ]
}

async function terminals(context: RouteContext): Promise<DebugRow[]> {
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

async function jobs(context: RouteContext): Promise<DebugRow[]> {
  const root = context.options.root
  if (root !== globalRoot(context))
    return [
      {
        id: 'jobs-global',
        title: 'Personal Assistant jobs',
        fields: [field('Scope', 'Global workspace')],
        detail:
          'Select the Agent Center global workspace to inspect scheduled jobs and email activity.',
      },
    ]
  const { summaries } = await context.conversationSummaries.list()
  const [{ jobs }, { state }, { accounts }, { notifications }, { status: sync }] =
    await Promise.all([
      listJobSummaries({ root, conversations: summaries }),
      readJobState({ root }),
      listEmailAccounts({ root }),
      listEmailNotifications({ root, includeArchived: true }),
      readEmailSyncStatus({ root }),
    ])
  const jobRows = jobs
    .filter((job) => job.state !== 'add')
    .map((job): DebugRow => {
      const latest = state.runs.filter((run) => run.jobId === job.id).at(-1)
      const conversation = summaries.find(
        (candidate) => candidate.id === latest?.conversationId,
      )
      const jobError = job.problem || latest?.error || conversation?.lastError
      const working = Boolean(conversation?.workingSince)
      const due =
        job.state === 'on' && job.nextRunAt && Date.parse(job.nextRunAt) <= Date.now()
      return {
        id: job.id,
        title: job.name,
        status: working ? 'Running' : jobError ? 'Failed' : due ? 'Due' : job.state,
        tone: jobError
          ? 'bad'
          : due
            ? 'warning'
            : job.state === 'on'
              ? 'good'
              : 'neutral',
        fields: [
          field('Kind', job.kind),
          field('Next run', timestamp(job.nextRunAt)),
          field('Last run', timestamp(latest?.at)),
          field('Last outcome', latest?.outcome ?? '—'),
          field('Runs in 30 days', job.runsIn30Days),
        ],
        ...(jobError ? { detail: cleanLog(jobError) } : {}),
        actions:
          job.kind === 'scheduled' && job.state === 'on' && !working ? ['run-job'] : [],
      }
    })
  return [
    ...jobRows,
    ...accounts.map((account): DebugRow => {
      const result = sync?.accounts.find((entry) => entry.id === account.id)
      return {
        id: `email:${account.id}`,
        title: 'Email · ' + account.label,
        status: result?.error ? 'Sync failed' : result ? 'Synced' : 'Connected',
        tone: result?.error ? 'bad' : 'good',
        fields: [
          field('Connection', account.mode),
          field('Connected since', account.connectedAt),
          field('Last sync', result ? timestamp(sync?.checkedAt) : '—'),
          field(
            'Last notification',
            timestamp(
              notifications.find((item) => item.emailAccountId === account.id)?.createdAt,
            ),
          ),
        ],
        ...(result?.error ? { detail: cleanLog(result.error) } : {}),
        actions: ['sync-email'],
      }
    }),
  ]
}

async function network(context: RouteContext): Promise<DebugRow[]> {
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

async function database(context: RouteContext): Promise<DebugRow[]> {
  const { databasePath } = resolveDatabasePath({})
  const { health } = inspectDatabase({
    databasePath,
    repositoryRoot: context.options.root,
  })
  const folder = join(dirname(databasePath), 'backups')
  const backupNames = await readdir(folder).catch(() => [])
  const backups = await Promise.all(
    backupNames
      .filter((name) => /^pre-migration-.*\.sqlite$/.test(name))
      .sort()
      .reverse()
      .slice(0, 30)
      .map(async (name) => ({
        name,
        info: await stat(join(folder, name)).catch(() => null),
      })),
  )
  return [
    {
      id: 'database',
      title: 'Local database',
      status: health.status,
      tone:
        health.status === 'healthy'
          ? 'good'
          : health.status === 'needs_migration'
            ? 'warning'
            : 'bad',
      fields: [
        field('Size', bytes(health.sizeBytes)),
        field('SQLite', health.runtime.sqlite ?? '—'),
        field(
          'Integrity',
          health.integrity ? (health.integrity.ok ? 'Passed' : 'Failed') : 'Unavailable',
        ),
        field('Journal', health.settings?.journalMode ?? '—'),
        field(
          'Backups',
          backupNames.filter((name) => /^pre-migration-.*\.sqlite$/.test(name)).length,
        ),
      ],
      ...(health.error ? { detail: cleanLog(health.error.message) } : {}),
    },
    ...health.migrations.map((migration): DebugRow => ({
      id: `migration:${migration.owner}`,
      title: migration.owner,
      status: migration.state,
      tone:
        migration.state === 'current'
          ? 'good'
          : migration.state === 'pending'
            ? 'warning'
            : 'bad',
      fields: [
        field('Applied version', migration.appliedVersion),
        field('Expected version', migration.latestVersion),
      ],
    })),
    ...backups.map(({ name, info }): DebugRow => ({
      id: name,
      title: 'Migration backup',
      fields: [
        field('File', name),
        field('Size', info ? bytes(info.size) : 'Unavailable'),
        field('Created', timestamp(info?.mtime.toISOString())),
      ],
    })),
  ]
}

function diskUsage(path: string): Promise<string> {
  if (process.platform === 'win32') return Promise.resolve('Unavailable')
  return new Promise((resolve) =>
    execFile('du', ['-sk', path], { timeout: 2500, maxBuffer: 4096 }, (error, stdout) => {
      const kb = Number(stdout.split(/\s+/)[0])
      resolve(error || !Number.isFinite(kb) ? 'Unavailable' : bytes(kb * 1024))
    }),
  )
}

async function worktrees(context: RouteContext): Promise<DebugRow[]> {
  const workspaces = await context.workspaces.list().catch(() => [])
  return Promise.all(
    workspaces.slice(0, 100).map(async (workspace): Promise<DebugRow> => {
      const [status, size] = await Promise.all([
        runGit({
          root: workspace.path,
          args: ['status', '--porcelain'],
          timeoutMs: 5000,
        }),
        workspace.main ? Promise.resolve('—') : diskUsage(workspace.path),
      ])
      const clean = status.ok && !status.stdout
      const merged =
        !workspace.main &&
        clean &&
        workspace.branch &&
        (
          await runGit({
            root: context.options.root,
            args: ['merge-base', '--is-ancestor', workspace.branch, 'main'],
            timeoutMs: 5000,
          })
        ).ok
      return {
        id: workspace.id,
        title: workspace.name,
        status: workspace.main
          ? 'Main'
          : !status.ok
            ? 'Unavailable'
            : clean
              ? 'Clean'
              : 'Changes present',
        tone: clean ? 'good' : 'neutral',
        fields: [
          field('Branch', workspace.branch ?? 'Detached'),
          field('Disk usage', size),
          field('Last commit', timestamp(workspace.lastModified)),
          field(
            'Cleanup',
            workspace.main
              ? 'Main checkout'
              : merged
                ? 'Clean and merged'
                : 'Keep for review',
          ),
        ],
      }
    }),
  )
}

async function updates(): Promise<DebugRow[]> {
  const [state, update, { entries }, previewRevision] = await Promise.all([
    readHostState({ userData: userData() }),
    readUpdateLog({ userData: userData(), maxLines: 10 }),
    readUpdateHistory({ userData: userData() }),
    process.env.AGENT_CENTER_HOME
      ? runGit({
          root: process.env.AGENT_CENTER_HOME,
          args: ['rev-parse', 'HEAD'],
          timeoutMs: 2000,
        })
      : Promise.resolve(null),
  ])
  return [
    {
      id: 'build',
      title: 'Agent Center build',
      fields: [
        field(
          'Running build',
          process.env.AGENT_CENTER_BUILD === 'dev' ? 'Preview' : 'Agent Center',
        ),
        field('Installed commit', state.current?.commit ?? 'Source checkout'),
        field(
          'Running revision',
          previewRevision?.ok ? previewRevision.stdout : (state.current?.commit ?? '—'),
        ),
        field('Previous commit', state.previous?.commit ?? '—'),
        field('Installed at', timestamp(state.current?.createdAt)),
      ],
    },
    ...(update
      ? [
          {
            id: 'update',
            title: 'Latest update',
            status: update.finishedAt
              ? update.ok
                ? 'Succeeded'
                : 'Failed'
              : 'In progress',
            tone: (update.finishedAt
              ? update.ok
                ? 'good'
                : 'bad'
              : 'neutral') as DebugRow['tone'],
            fields: [
              field('Started', update.startedAt),
              field('Finished', timestamp(update.finishedAt)),
              field('Target commit', update.summary?.to ?? '—'),
              field('Changes', update.summary?.total ?? '—'),
            ],
            ...(update.message ? { detail: cleanLog(update.message) } : {}),
          },
        ]
      : []),
    ...entries
      .filter((entry) => entry.startedAt !== update?.startedAt)
      .map((entry): DebugRow => ({
        id: `update:${entry.startedAt}`,
        title: 'Previous update',
        status: entry.ok ? 'Succeeded' : 'Failed',
        tone: entry.ok ? 'good' : 'bad',
        fields: [
          field('Started', entry.startedAt),
          field('Finished', entry.finishedAt),
          field('Commit', entry.commit ?? '—'),
        ],
        ...(entry.message ? { detail: cleanLog(entry.message) } : {}),
      })),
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
