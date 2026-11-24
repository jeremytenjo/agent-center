import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import './styles.css'
import { setProjectStorageScope } from './lib/projectStorage/projectStorage'

async function start(): Promise<void> {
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
          <div className='min-h-0 flex-1 overflow-auto [&_.h-screen]:h-full [&_.min-h-screen]:min-h-full'>
            <App />
          </div>
        </div>
      ) : (
        <App />
      )}
    </StrictMode>,
  )
  if (window.agentCenterDesktop) {
    const debug = document.createElement('pre')
    debug.style.cssText =
      'position:fixed;left:8px;bottom:8px;z-index:2147483647;max-height:50vh;overflow:auto;background:rgba(0,0,0,.92);color:#7f7;font:10px monospace;padding:8px;border:1px solid #0f0;white-space:pre-wrap;max-width:48vw'
    document.body.appendChild(debug)
    const report = (): void => {
      const nodes = [...document.querySelectorAll<HTMLElement>('*')].filter((el) => {
        const style = getComputedStyle(el)
        return (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight + 1
        )
      })
      debug.textContent = nodes
        .map(
          (el) =>
            `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 70)} sh=${el.scrollHeight} ch=${el.clientHeight} top=${Math.round(el.getBoundingClientRect().top)}`,
        )
        .join('\n')
    }
    report()
    setInterval(report, 1000)
  }
}

void start()
