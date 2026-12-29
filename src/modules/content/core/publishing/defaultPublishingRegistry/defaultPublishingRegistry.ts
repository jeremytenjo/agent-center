import { publishingRegistry } from '../publishingAdapters/publishingAdapters'
import { linkedInAdapter } from '../publishingAdapters/linkedIn/linkedIn'
import { websiteAdapter } from '../publishingAdapters/website/website'
import { mdxWebsiteAdapter } from '../publishingAdapters/mdxWebsite/mdxWebsite'
import { manualAdapter } from '../publishingAdapters/manual/manual'
import { redditAdapter } from '../publishingAdapters/reddit/reddit'
import { blueskyAdapter } from '../publishingAdapters/bluesky/bluesky'
import { mastodonAdapter } from '../publishingAdapters/mastodon/mastodon'
import { devToAdapter } from '../publishingAdapters/devTo/devTo'
import { discordAdapter } from '../publishingAdapters/discord/discord'

export const defaultPublishingRegistry = publishingRegistry({
  adapters: [
    websiteAdapter,
    mdxWebsiteAdapter().adapter,
    linkedInAdapter().adapter,
    redditAdapter().adapter,
    blueskyAdapter().adapter,
    mastodonAdapter().adapter,
    devToAdapter().adapter,
    discordAdapter().adapter,
    manualAdapter,
  ],
}).entries
