import { SectionErrorBoundary } from '../components/ui/SectionErrorBoundary/SectionErrorBoundary'
import { lazy, StrictMode, Suspense, useEffect, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { SWRConfig } from 'swr'

import './styles.css'
import { AppErrorBoundary } from './shells/AppErrorBoundary/AppErrorBoundary'
import { Skeleton } from '../components/ui/skeleton'
import { setProjectStartup } from '../utils/project/projectStartup/projectStartup'
import { setProjectStorageScope } from '../utils/project/projectStorage/projectStorage'
import { restoreLastAgentChat } from '../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { persistedSwrConfig } from '../utils/api/apiCache/persistedSwrCache'
import { desktopBridge, hostKind } from '../utils/host/host/host'
import { gatewayScope } from '../utils/host/host/gatewayScope'
import { isPhoneLayout } from '../utils/host/host/usePhoneLayout'
import { apiUrl } from '../utils/api/api/api'

const EmailOutbox = lazy(() =>
  import('../modules/email/ui/EmailOutbox/EmailOutbox').then((module) => ({
    default: module.EmailOutbox,
  })),
)

function ProjectShellPainted() {
  useEffect(() => {
    let painted = 0
    const frame = requestAnimationFrame(() => {
      painted = requestAnimationFrame(() => desktopBridge()?.projectHomeReady())
    })
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(painted)
    }
  }, [])
  return null
}

async function start(): Promise<void> {
  if (desktopBridge()) document.documentElement.classList.add('desktop-shell')
  const root = document.getElementById('root')
  if (!root) throw new Error('Root element not found.')

  // A phone page under a scope opens the app once its session checks out, so
  // fetch the app's code meanwhile instead of after.
  if (hostKind() === 'web' && gatewayScope()) void import('./App').catch(() => undefined)
  // Behind the phone gateway the page path names the server to talk to.
  const phone =
    hostKind() === 'web'
      ? await import('../modules/phoneAccess/ui/startPhoneGateway/startPhoneGateway')
      : undefined
  const gateway = phone ? await phone.startPhoneGateway() : { kind: 'none' as const }
  if (gateway.kind === 'redirect') return
  if (gateway.kind === 'screen') {
    createRoot(root).render(<StrictMode>{gateway.screen}</StrictMode>)
    return
  }
  const gatewayStorage =
    gateway.kind === 'app' && phone ? phone.gatewayStorageScope(gateway.scope) : null

  const bootstrap = desktopBridge()
    ?.projectBootstrap?.()
    .catch(() => null)
  const scope = Promise.resolve(bootstrap).then(async (startup) => {
    setProjectStartup({ startup: startup ?? null })
    if (startup) return startup.storageScope
    if (gatewayStorage) return gatewayStorage
    return fetch(apiUrl('/api/project/storage-scope'), {
      signal: AbortSignal.timeout(3000),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Project scope unavailable')
        return ((await response.json()) as { scope: string }).scope
      })
      .catch(() => `unavailable-${crypto.randomUUID()}`)
  })
  const app = import('./App')
  const [titleBar, databaseNotice, updateLog, storageScope] = await Promise.all([
    desktopBridge()?.isMac ? import('./shells/DesktopTitleBar/DesktopTitleBar') : null,
    desktopBridge()?.isMac
      ? import('../modules/hostUpdate/ui/DatabaseUpdateNotice/DatabaseUpdateNotice')
      : null,
    desktopBridge()?.isMac
      ? import('../modules/hostUpdate/ui/HostUpdateLogSidebar/HostUpdateLogSidebar')
      : null,
    scope,
  ])
  const DesktopTitleBar = titleBar?.DesktopTitleBar
  const DatabaseUpdateNotice = databaseNotice?.DatabaseUpdateNotice
  const HostUpdateLogSidebar = updateLog?.HostUpdateLogSidebar
  setProjectStorageScope({ scope: storageScope })
  // A phone opens on the list; the chat it last showed is one tap away.
  if (!isPhoneLayout()) restoreLastAgentChat()
  const swrConfig = gatewayStorage ? persistedSwrConfig({ scope: gatewayStorage }) : null

  // A phone shows one column: the list it opens on.
  const fallback = isPhoneLayout() ? (
    <div
      role='status'
      aria-label='Loading application'
      className='flex h-dvh min-h-0 flex-col gap-3 bg-background p-4 pt-[max(1rem,env(safe-area-inset-top))]'
    >
      <Skeleton className='h-8 w-40 rounded-md' />
      <Skeleton className='h-9 w-full rounded-lg' />
      {[0, 1, 2, 3, 4].map((item) => (
        <Skeleton key={item} className='h-16 w-full rounded-xl' />
      ))}
    </div>
  ) : (
    <div
      role='status'
      aria-label='Loading application'
      className='flex h-full min-h-0 bg-background'
    >
      <div className='flex w-72 shrink-0 flex-col gap-3 border-r border-border p-3'>
        <Skeleton className='h-8 w-full rounded-md' />
        <Skeleton className='h-7 w-full rounded-md' />
        <Skeleton className='h-7 w-5/6 rounded-md' />
        <Skeleton className='h-7 w-3/4 rounded-md' />
      </div>
      <div className='flex min-h-0 min-w-0 flex-1 flex-col'>
        <div className='flex h-10 shrink-0 items-center gap-2 border-b border-border px-3'>
          <Skeleton className='h-6 w-24 rounded-md' />
          <Skeleton className='h-6 w-24 rounded-md' />
          <Skeleton className='h-6 w-20 rounded-md' />
        </div>
        <div className='flex min-h-0 flex-1 flex-col gap-3 p-4'>
          <Skeleton className='h-8 w-64 max-w-full rounded-md' />
          <Skeleton className='min-h-0 w-full flex-1 rounded-xl' />
        </div>
      </div>
      <div className='flex w-11 shrink-0 flex-col items-center gap-2 border-l border-border py-2'>
        {[0, 1, 2, 3].map((item) => (
          <Skeleton key={item} className='size-7 rounded-md' />
        ))}
      </div>
    </div>
  )
  const renderer = createRoot(root)
  const render = (props: { App?: ComponentType }) => {
    const app = props.App ? <props.App /> : null
    const content =
      swrConfig && app ? <SWRConfig value={swrConfig}>{app}</SWRConfig> : app
    renderer.render(
      <StrictMode>
        {DesktopTitleBar ? (
          <div className='flex h-screen min-h-0 flex-col overflow-hidden'>
            <DesktopTitleBar />
            {DatabaseUpdateNotice ? <DatabaseUpdateNotice /> : null}
            <ProjectShellPainted />
            <div className='flex min-h-0 flex-1 overflow-hidden'>
              <div className='min-w-0 flex-1 overflow-hidden [&_.h-screen]:h-full [&_.min-h-screen]:min-h-full'>
                <AppErrorBoundary>
                  <Suspense fallback={fallback}>{content}</Suspense>
                </AppErrorBoundary>
              </div>
              {/* The output of a running Agent Center update or promotion. */}
              {HostUpdateLogSidebar ? <HostUpdateLogSidebar /> : null}
            </div>
          </div>
        ) : (
          <AppErrorBoundary>
            <Suspense fallback={fallback}>
              {content}
              <ProjectShellPainted />
            </Suspense>
          </AppErrorBoundary>
        )}
        {app && (
          <SectionErrorBoundary label='Email outbox'>
            <Suspense fallback={null}>
              <EmailOutbox />
            </Suspense>
          </SectionErrorBoundary>
        )}
      </StrictMode>,
    )
  }

  if (DesktopTitleBar) render({})
  const { App } = await app
  render({ App })
}

void start()
