import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import './styles.css'
import { App } from './App'
import { DesktopTitleBar } from './components/DesktopTitleBar/DesktopTitleBar'

const root = document.getElementById('root')
if (!root) throw new Error('Root element not found.')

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
