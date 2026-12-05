import type { AgentConversationCta } from '../../schemas/agentType.schema'

/**
 * Provider setup copy shared by the setup conversation bootstrap (browser) and
 * the conversation runner (server). It has no runtime dependencies so both
 * sides can import it.
 */

/** Jump to General project settings from any setup assistant message. */
export const projectSettingsCta: AgentConversationCta = {
  id: 'project-settings',
  label: 'Open General settings',
  description: 'Project configuration, providers, and defaults',
  action: 'settings:general',
}

/**
 * The first thing a new project sees in the Project setup conversation when no
 * provider is connected, and the reply the assistant gives when the user writes
 * before connecting one. It never tells the user to run a CLI command.
 */
export const providerSetupMessage: { text: string; ctas: AgentConversationCta[] } = {
  text: [
    'Add an AI provider in General settings to use the Agent Center Assistant and every agent conversation.',
    '',
    'To set up this project:',
    '',
    '1. Open General settings.',
    '2. Under AI providers, choose Add provider. Choose Claude or OpenAI to sign in, DeepSeek to add an API key, or Antigravity to use your CLI sign-in.',
    '3. Come back to this conversation and send a message. I’ll walk you through the rest of the setup.',
  ].join('\n'),
  ctas: [projectSettingsCta],
}

/** Earlier provider reminders; hidden so existing conversations show one copy. */
export function isLegacyProviderSetupMessage(text: string): boolean {
  return (
    text.startsWith('Which AI provider should this project use?') ||
    text ===
      'Add an AI provider in General settings to use the Agent Center Assistant and every agent conversation.'
  )
}

/** Shown outside setup when a conversation's provider was never connected. */
export const aiProviderRequiredMessage =
  'No AI provider is set up for this project. Open General settings, add one under AI providers, then send again.'

/** Shown outside setup when a conversation runs into a signed-out Codex account. */
export const codexSignInRequiredMessage =
  'Codex is not signed in for this project. Open General settings, sign in to OpenAI under AI providers, then send again.'

/** Shown outside setup when a conversation runs into a signed-out Claude Code login. */
export const claudeSignInRequiredMessage =
  'Claude is not signed in for this project. Open General settings, sign in to Claude under AI providers, then send again.'
