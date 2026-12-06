import { publishingRegistry } from '../publishingAdapters/publishingAdapters'
import { xAdapter } from '../publishingAdapters/x/x'
import { linkedInAdapter } from '../publishingAdapters/linkedIn/linkedIn'
import { githubReleasesAdapter } from '../publishingAdapters/githubReleases/githubReleases'
import { websiteAdapter } from '../publishingAdapters/website/website'
import { mdxWebsiteAdapter } from '../publishingAdapters/mdxWebsite/mdxWebsite'
import { manualAdapter } from '../publishingAdapters/manual/manual'
import { redditAdapter } from '../publishingAdapters/reddit/reddit'
import { blueskyAdapter } from '../publishingAdapters/bluesky/bluesky'
import { mastodonAdapter } from '../publishingAdapters/mastodon/mastodon'
import { devToAdapter } from '../publishingAdapters/devTo/devTo'

export const defaultPublishingRegistry = publishingRegistry({
  adapters: [
    xAdapter().adapter,
    websiteAdapter,
    mdxWebsiteAdapter().adapter,
    linkedInAdapter().adapter,
    githubReleasesAdapter().adapter,
    redditAdapter().adapter,
    blueskyAdapter().adapter,
    mastodonAdapter().adapter,
    devToAdapter().adapter,
    manualAdapter,
  ],
}).entries
