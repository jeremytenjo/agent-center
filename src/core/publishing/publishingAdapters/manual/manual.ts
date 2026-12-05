import type { PublishingAdapter } from '../publishingAdapters'

export const manualAdapter: PublishingAdapter = {
  contractVersion: 1,
  version: 1,
  id: 'manual',
  label: 'Manual export',
  capabilities: [
    'text',
    'markdown',
    'articles',
    'images',
    'video',
    'multiple-media',
    'threads',
    'url',
  ],
  async validate() {
    return { errors: [], warnings: [] }
  },
}
