import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import './styles.css'
import { setProjectStorageScope } from './lib/projectStorage/projectStorage'

async function start(): Promise<void> {
  if (window.agentCenterDesktop) document.documentElement.classList.add('desktop-shell')
  const root = document.getElementById('root')
  if (!root) throw new Error('Root element not found.')
  const scope = await fetch('/api/project/storage-scope')
    .then(async (response) => {
      if (!response.ok) throw new Error('Project scope unavailable')
      return ((await response.json()) as { scope: string }).scope
    })
    .catch(() => `unavailable-${crypto.randomUUID()}`)
  setProjectStorageScope({ scope })
  const [{ App }, { DesktopTitleBar }] = await Promise.all([
    import('./App'),
    import('./components/DesktopTitleBar/DesktopTitleBar'),
  ])

  createRoot(root).render(
    <StrictMode>
      {window.agentCenterDesktop?.isMac ? (
        <div className='flex h-screen min-h-0 flex-col overflow-hidden'>
          <DesktopTitleBar />
          <div className='min-h-0 flex-1 overflow-hidden [&_.h-screen]:h-full [&_.min-h-screen]:min-h-full'>
            <App />
          </div>
        </div>
      ) : (
        <App />
      )}
    </StrictMode>,
  )
}

void start()
