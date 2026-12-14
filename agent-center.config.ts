import { defineAgentCenterConfig } from '@agent-center/schemas/define'

export default defineAgentCenterConfig({
  preview: {
    command: 'npx',
    args: ['vite', '--host', '127.0.0.1', '--port', '{port}', '--strictPort'],
  },
  features: {
    path: 'features',
  },
  workspaces: {
    agentWorktrees: true,
  },
  project: {
    logoPath: 'public/logo-dark.png',
  },
})
