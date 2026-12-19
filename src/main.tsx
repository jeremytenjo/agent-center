import { StrictMode, Suspense, useEffect, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'

import './styles.css'
import { AppErrorBoundary } from './components/AppErrorBoundary/AppErrorBoundary'
import { Skeleton } from './components/ui/skeleton'
import { setProjectStartup } from './lib/projectStartup/projectStartup'
import { setProjectStorageScope } from './lib/projectStorage/projectStorage'
import { restoreLastAgentChat } from './lib/agentFeatureUrl'

function ProjectShellPainted() {
  useEffect(() => {
    let painted = 0
    const frame = requestAnimationFrame(() => {
      painted = requestAnimationFrame(() => window.agentCenterDesktop?.projectHomeReady())
    })
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(painted)
    }
  }, [])
  return null
}

async function start(): Promise<void> {
  if (window.agentCenterDesktop) document.documentElement.classList.add('desktop-shell')
  const root = document.getElementById('root')
  if (!root) throw new Error('Root element not found.')

  const bootstrap = window.agentCenterDesktop?.projectBootstrap?.().catch(() => null)
  const scope = Promise.resolve(bootstrap).then(async (startup) => {
    setProjectStartup({ startup: startup ?? null })
    if (startup) return startup.storageScope
    return fetch('/api/project/storage-scope', { signal: AbortSignal.timeout(3000) })
      .then(async (response) => {
        if (!response.ok) throw new Error('Project scope unavailable')
        return ((await response.json()) as { scope: string }).scope
      })
      .catch(() => `unavailable-${crypto.randomUUID()}`)
  })
  const app = import('./App')
  const [titleBar, databaseNotice, updateLog, storageScope] = await Promise.all([
    window.agentCenterDesktop?.isMac
      ? import('./components/DesktopTitleBar/DesktopTitleBar')
      : null,
    window.agentCenterDesktop?.isMac
      ? import('./components/DatabaseUpdateNotice/DatabaseUpdateNotice')
      : null,
    window.agentCenterDesktop?.isMac
      ? import('./components/HostUpdateLogSidebar/HostUpdateLogSidebar')
      : null,
    scope,
  ])
  const DesktopTitleBar = titleBar?.DesktopTitleBar
  const DatabaseUpdateNotice = databaseNotice?.DatabaseUpdateNotice
  const HostUpdateLogSidebar = updateLog?.HostUpdateLogSidebar
  setProjectStorageScope({ scope: storageScope })
  restoreLastAgentChat()

  const fallback = (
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
    const content = props.App ? <props.App /> : null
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
      </StrictMode>,
    )
  }

  if (DesktopTitleBar) render({})
  const { App } = await app
  render({ App })
}

void start()
