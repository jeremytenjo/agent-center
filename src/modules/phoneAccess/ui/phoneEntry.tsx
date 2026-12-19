import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { SWRConfig } from 'swr'

import '../../../styles.css'
import './phone.css'
import { PhoneApp } from './PhoneApp/PhoneApp'
import { phoneSwrConfig } from './utils/phoneSwr/phoneSwr'

const root = document.getElementById('root')
if (!root) throw new Error('Root element not found.')
createRoot(root).render(
  <StrictMode>
    <SWRConfig value={phoneSwrConfig}>
      <PhoneApp />
    </SWRConfig>
  </StrictMode>,
)

if ('serviceWorker' in navigator)
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  })

// Prevent iOS Safari pinch-to-zoom gestures in the standalone PWA.
const preventZoom = (event: Event): void => {
  event.preventDefault()
}
document.addEventListener('gesturestart', preventZoom, { passive: false })
document.addEventListener('gesturechange', preventZoom, { passive: false })
