export type SocialPlatformApi = {
  secretLabel: string
  secretPlaceholder: string
  secretHint: string
  needsTarget?: boolean
  targetLabel?: string
  targetPlaceholder?: string
}

export type SocialPlatformOAuth = {
  clientIdLabel: string
  clientIdPlaceholder: string
  clientIdHint: string
}

export type SocialPlatform = {
  id: string
  label: string
  destination: string
  handlePlaceholder: string
  urlPlaceholder: string
  /** When set, the platform supports direct API publishing with a pasted key/app password. */
  api?: SocialPlatformApi
  /** When set, the platform supports direct API publishing via browser OAuth. */
  oauth?: SocialPlatformOAuth
  /** When true, the user can configure target channels/subreddits on each account. */
  supportsChannels?: boolean
  channelsLabel?: string
  channelsPlaceholder?: string
  channelPrefix?: string
}

/**
 * Social platforms Content Studio can post to. Platforms with `api` default to
 * fast direct API publishing (credentials stored in macOS Keychain) and still
 * allow computer-use accounts as a fallback.
 */
export const SOCIAL_PLATFORMS: SocialPlatform[] = [
  {
    id: 'twitter',
    label: 'Twitter (X)',
    destination: 'x',
    handlePlaceholder: '@username',
    urlPlaceholder: 'https://x.com/username',
  },
  {
    id: 'bluesky',
    label: 'Bluesky',
    destination: 'bluesky',
    handlePlaceholder: '@handle.bsky.social',
    urlPlaceholder: 'https://bsky.app/profile/handle.bsky.social',
    api: {
      secretLabel: 'App password',
      secretPlaceholder: 'xxxx-xxxx-xxxx-xxxx',
      secretHint:
        'Create an app password in Bluesky Settings › Privacy and security › App passwords. Saved in macOS Keychain.',
      needsTarget: true,
      targetLabel: 'Bluesky handle',
      targetPlaceholder: 'you.bsky.social',
    },
  },
  {
    id: 'youtube',
    label: 'YouTube',
    destination: 'youtube',
    handlePlaceholder: '@channel',
    urlPlaceholder: 'https://youtube.com/@channel',
  },
  {
    id: 'instagram',
    label: 'Instagram',
    destination: 'instagram',
    handlePlaceholder: '@username',
    urlPlaceholder: 'https://instagram.com/username',
  },
  {
    id: 'facebook',
    label: 'Facebook',
    destination: 'facebook',
    handlePlaceholder: 'username or page',
    urlPlaceholder: 'https://facebook.com/page',
  },
  {
    id: 'devto',
    label: 'Dev.to',
    destination: 'dev-to',
    handlePlaceholder: '@username',
    urlPlaceholder: 'https://dev.to/username',
    api: {
      secretLabel: 'DEV API key',
      secretPlaceholder: 'Paste your DEV API key',
      secretHint:
        'Generate a key at dev.to/settings/extensions under DEV Community API Keys. Saved in macOS Keychain.',
    },
  },
  {
    id: 'reddit',
    label: 'Reddit',
    destination: 'reddit',
    handlePlaceholder: 'u/username',
    urlPlaceholder: 'https://www.reddit.com/user/username',
    oauth: {
      clientIdLabel: 'Reddit OAuth client ID',
      clientIdPlaceholder: 'Paste your Reddit app client ID',
      clientIdHint:
        'Create an "installed app" at reddit.com/prefs/apps with redirect URI http://127.0.0.1:39178/agent-center-publishing.',
    },
    supportsChannels: true,
    channelsLabel: 'Subreddits (channels)',
    channelsPlaceholder: 'r/SideProject, r/webdev',
    channelPrefix: 'r/',
  },
]
