export type SocialPlatform = {
  id: string
  label: string
  destination: string
  handlePlaceholder: string
  urlPlaceholder: string
}

/**
 * Social platforms Content Studio can post to. Every platform supports adding
 * a browser / computer-use account by username so an agent can verify the
 * signed-in browser session before posting.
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
  },
]
