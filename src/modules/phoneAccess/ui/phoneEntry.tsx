import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '../../../styles.css'
import './phone.css'
import { PhoneApp } from './PhoneApp/PhoneApp'

const root = document.getElementById('root')
if (!root) throw new Error('Root element not found.')
createRoot(root).render(
  <StrictMode>
    <PhoneApp />
  </StrictMode>,
)

if ('serviceWorker' in navigator)
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  })
