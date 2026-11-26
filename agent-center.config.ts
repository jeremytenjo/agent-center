import { defineAgentCenterConfig } from '@agent-center/schemas/define'

// Agent Center develops itself in Agent Center. Agents work in their own
// worktrees so the checkout the host snapshot comes from only changes at merge.
export default defineAgentCenterConfig({
  preview: {
    command: 'npx',
    args: ['vite', '--host', '127.0.0.1', '--port', '{port}', '--strictPort'],
  },
  workspaces: {
    agentWorktrees: true,
  },
})
