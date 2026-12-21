import type {
  WritingStrategyInput,
  WritingProfileInput,
  WritingScope,
  WritingExampleInput,
  WritingPreferenceInput,
} from '../../../../../schemas/writing.schema'
import type {
  listPreferences,
  readFeedback,
} from '../../../core/writing/writingEditorial/writingEditorial'
import type { Profile } from '../../../core/writing/writingProfiles/writingProfiles'

export type Strategy = {
  id: string
  version?: number
  activeVersion: number
  archived: boolean
  config: WritingStrategyInput
}

export type Preference = ReturnType<typeof listPreferences>['preferences'][number]

export type Editor =
  | {
      kind: 'profile'
      value: WritingProfileInput
      scope: WritingScope
      id?: string
      expectedVersion?: number
    }
  | { kind: 'strategy'; value: WritingStrategyInput; id?: string }
  | { kind: 'example'; value: WritingExampleInput; profile: Profile; id?: string }
  | {
      kind: 'preference'
      value: WritingPreferenceInput
      scope: WritingScope
      id?: string
    }

export type Feedback = ReturnType<typeof readFeedback>['feedback']

export type VersionSummary = { version: number; createdAt: string; brandDigest?: string }

export const pageSize = 20

export const sections = [
  { id: 'profiles', label: 'Profiles' },
  { id: 'examples', label: 'Writing Examples' },
  { id: 'preferences', label: 'Editorial Preferences' },
  { id: 'feedback', label: 'Feedback' },
]
