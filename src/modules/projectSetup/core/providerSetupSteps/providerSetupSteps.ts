import type { AgentConversationCta } from '../../../../schemas/agentType.schema'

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

export const connectProviderCta: AgentConversationCta = {
  id: 'connect-provider',
  label: 'Connect an AI provider',
  action: 'setup-provider:choose',
}

export const providerSetupMessage: { text: string; ctas: AgentConversationCta[] } = {
  text: 'Connect an AI provider to start chatting with agents in this project.',
  ctas: [connectProviderCta],
}

/** Setup progress supplies these controls even in conversations saved by older versions. */
export function isProviderSetupMessage(props: { role: string; text: string }): boolean {
  const { role, text } = props
  if (role !== 'agent') return false
  return (
    text === providerSetupMessage.text ||
    text.startsWith('Which AI provider should this project use?') ||
    text.startsWith(
      'Add an AI provider in General settings to use the Agent Center Assistant',
    )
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
