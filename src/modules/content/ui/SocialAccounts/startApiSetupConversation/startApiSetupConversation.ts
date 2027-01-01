import { SETUP_ASSISTANT_AGENT_TYPE_ID } from '../../../../../schemas/agentType.schema'
import { apiPost } from '../../../../../utils/api/api/api'
import { openConversation } from '../../../../conversations/lib/openConversation/openConversation'
import type { SocialPlatform } from '../socialPlatforms/socialPlatforms'

const PLATFORM_SETUP_URLS: Record<string, { url: string; steps: string }> = {
  bluesky: {
    url: 'https://bsky.app/settings/app-passwords',
    steps:
      'Open Bluesky App Passwords, confirm the signed-in Bluesky handle, create a new app password named "Agent Center", and connect it in Agent Center.',
  },
  'dev-to': {
    url: 'https://dev.to/settings/extensions',
    steps:
      'Open DEV Settings › Extensions, scroll to "DEV Community API Keys", generate a new key named "Agent Center", and connect it in Agent Center.',
  },
  reddit: {
    url: 'https://www.reddit.com/prefs/apps',
    steps:
      'Open Reddit Preferences › Apps, create an "installed app" named "Agent Center" with redirect URI http://127.0.0.1:39178/agent-center-publishing, copy its client ID, and help finish connecting it in Agent Center.',
  },
}

/** Builds the kickoff prompt for the Agent Center Assistant to set up an API publishing account. */
export function buildApiSetupPrompt(props: {
  platform: SocialPlatform
  projectId?: string
  username?: string
}): { prompt: string } {
  const { platform, projectId, username } = props
  const guide = PLATFORM_SETUP_URLS[platform.destination]
  const scope = projectId
    ? `this project's Content Studio Settings › Publishing Accounts`
    : `Global Settings › Content Studio › Social Accounts`
  const ownership = projectId ? 'project' : 'personal'
  const targetArg = platform.api?.needsTarget ? ' --target "<handle>"' : ''
  const projectArg = projectId ? ` --project "${projectId}"` : ''
  const connectCommand = `printf '%s' '<generated-secret>' | npx tsx "\${AGENT_CENTER_HOME:-.}/src/cli/ac.ts" content connect-key --destination ${platform.destination}${targetArg} --ownership ${ownership}${projectArg}`
  const step4 = platform.oauth
    ? `4. Give me the OAuth client ID to paste into the Agent Center Reddit form and click "Connect in browser" to finish OAuth authorization.`
    : `4. Connect it automatically by running: \`${connectCommand}\` (replace \`<generated-secret>\`${platform.api?.needsTarget ? ' and `<handle>`' : ''}). This verifies the credential, saves it directly into macOS Keychain, upgrades any existing computer-use account in place, and refreshes the Settings page live.`
  const lines = [
    `Help me set up direct API publishing for ${platform.label} in ${scope} using Agent Center's built-in Browser panel (\`agent-center-browser\`).`,
    ...(username?.trim() ? [`Handle / username: ${username.trim()}`] : []),
    '',
    ...(guide
      ? [`Settings page: ${guide.url}`, `Goal: ${guide.steps}`]
      : [
          `Goal: Get the ${platform.api?.secretLabel ?? platform.oauth?.clientIdLabel ?? 'API key'} needed for ${platform.label} and connect it in Agent Center.`,
        ]),
    '',
    'Instructions:',
    '1. Use the built-in Browser panel (`agent-center-browser`), NOT `agent-center-computer` and NOT an external browser like Chrome. Start with `browser_tabs` (`action: "list"`) to reuse an already signed-in tab if one is open; otherwise open the settings page with `browser_tabs` (`action: "open"`).',
    '2. Check if I am already signed in. If I need to sign in or approve 2FA, pause and ask me.',
    platform.oauth
      ? '3. Create the OAuth app named "Agent Center" and read the generated client ID.'
      : '3. Create the app password or API key named "Agent Center" and read the generated value.',
    step4,
    '5. Do NOT print passwords or API keys in your chat reply, and never save or commit secrets to any file or Git. Just confirm once connected.',
  ]
  return { prompt: lines.join('\n') }
}

/**
 * Starts a new Agent Center Assistant (`setup-assistant`) conversation
 * pre-prompted to fetch the platform's API key/app password via the Browser
 * panel, sends the kickoff message, and opens it in the Agents sidebar while
 * staying on the current Settings page.
 */
export async function startApiSetupConversation(props: {
  platform: SocialPlatform
  projectId?: string
  username?: string
}): Promise<{ conversationId: string }> {
  const inGlobalSettingsPage =
    typeof window === 'undefined' || (window.location.hash || '').startsWith('#/settings')
  const globalScope = !props.projectId && inGlobalSettingsPage
  const scopeQuery = globalScope ? '?scope=global' : ''
  const title = `Set up ${props.platform.label} API`
  const { conversation } = await apiPost<{ conversation: { id: string } }>({
    path: `/api/agent-conversations${scopeQuery}`,
    body: { typeId: SETUP_ASSISTANT_AGENT_TYPE_ID, title },
  })
  const { prompt } = buildApiSetupPrompt(props)
  await apiPost({
    path: `/api/agent-conversations/${encodeURIComponent(conversation.id)}/messages${scopeQuery}`,
    body: { message: prompt },
  })
  openConversation({ conversationId: conversation.id })
  return { conversationId: conversation.id }
}
