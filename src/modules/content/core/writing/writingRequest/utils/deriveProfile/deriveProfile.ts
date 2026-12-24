import { contentError } from '../../../../content/contentRepository/utils/contentFiles'
import { ERROR_CODES } from '../../../../../../../core/errors/AgentCenterError'
import { readBrandGuidelines } from '../../../writingBrand/writingBrand'
import {
  profileConfig,
  readProfileVersion,
  requireProfile,
  updateProfile,
  type WritingStore,
} from '../../../writingProfiles/writingProfiles'
import type { WritingOperation } from '../writingOperationSchema/writingOperationSchema'
import { checkProfileVersion } from '../checkProfileVersion/checkProfileVersion'

type Derive = Extract<WritingOperation, { operation: 'profile.derive' }>

/**
 * Makes a historical version the profile's new active version. A brand profile
 * derives only when the checked-out guidelines match that version's.
 */
export function deriveProfile(props: {
  store: WritingStore
  id: string
  version: Derive['version']
  expectedVersion?: number
}) {
  const { profile } = requireProfile({
    store: props.store,
    id: props.id,
    editable: true,
  })
  checkProfileVersion({
    current: profile.activeVersion,
    expected: props.expectedVersion,
  })
  const { version } = readProfileVersion({
    store: props.store,
    profile,
    version: props.version,
  })
  const { config } = profileConfig({ profile })
  if (
    config.useBrandGuidelines &&
    version.brandDigest !==
      readBrandGuidelines({ root: props.store.project.repositoryRoot }).guidelines?.digest
  )
    contentError({
      message:
        'The checked-out guidelines must match the selected historical version for this brand profile.',
    })
  if (!config.useBrandGuidelines) config.instructions = version.config.instructions
  const updated = updateProfile({ store: props.store, profile, config, force: true })
  if (config.useBrandGuidelines) {
    const derived = readProfileVersion({
      store: props.store,
      profile: updated.profile,
      version: updated.profile.activeVersion,
    })
    if (derived.version.brandDigest !== version.brandDigest)
      contentError({
        message: 'The brand guidelines changed during derivation. Reload and retry.',
        code: ERROR_CODES.conflict,
      })
  }
  return updated
}
