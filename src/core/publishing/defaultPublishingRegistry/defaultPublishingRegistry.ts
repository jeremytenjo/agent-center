import { publishingRegistry } from '../publishingAdapters/publishingAdapters'
import { xAdapter } from '../publishingAdapters/x/x'
import { linkedInAdapter } from '../publishingAdapters/linkedIn/linkedIn'
import { githubReleasesAdapter } from '../publishingAdapters/githubReleases/githubReleases'
import { websiteAdapter } from '../publishingAdapters/website/website'
import { manualAdapter } from '../publishingAdapters/manual/manual'

export const defaultPublishingRegistry = publishingRegistry({
  adapters: [
    xAdapter().adapter,
    websiteAdapter,
    linkedInAdapter().adapter,
    githubReleasesAdapter().adapter,
    manualAdapter,
  ],
}).entries
