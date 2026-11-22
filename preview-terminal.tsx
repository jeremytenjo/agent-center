import { createRoot } from 'react-dom/client'
import './src/styles.css'
import { WorkspaceTerminal } from './src/components/WorkspaceTerminal/WorkspaceTerminal'

createRoot(document.getElementById('root')!).render(
  <WorkspaceTerminal sessionKey='preview-scroll-test' />,
)
