export type SocialPlatformApi = {
  secretLabel: string
  secretPlaceholder: string
  secretHint: string
  needsTarget?: boolean
  targetLabel?: string
  targetPlaceholder?: string
}

export type SocialPlatform = {
  id: string
  label: string
  destination: string
  handlePlaceholder: string
  urlPlaceholder: string
  /** When set, the platform supports direct API publishing with a pasted key/app password. */
  api?: SocialPlatformApi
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
]
