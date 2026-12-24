import useSWR from 'swr'

import type {
  Profile,
  ProfileVersion,
} from '../../../../../core/writing/writingProfiles/writingProfiles'
import type { listExamples } from '../../../../../core/writing/writingExamples/writingExamples'
import type { listPreferences } from '../../../../../core/writing/writingEditorial/writingEditorial'
import {
  pageSize,
  type Strategy,
  type Feedback,
  type VersionSummary,
  type Preference,
} from '../../writingStudioTypes'

type WritingKey = (
  operation: string,
  input?: Record<string, unknown>,
  enabled?: boolean,
) => unknown[] | null
type WritingSend = <T>(operation: string, input?: Record<string, unknown>) => Promise<T>

/** Every list and detail the writing studio's current section needs. */
export function useWritingResources(props: {
  key: WritingKey
  send: WritingSend
  isStrategies: boolean
  section: string
  archived: boolean
  offset: number
  profileId: string
  feedbackId?: string
  selected?: string
  historyVersion: string
}) {
  const { key, send, isStrategies, section, archived, offset, profileId } = props
  const { feedbackId, selected, historyVersion } = props
  const listInput = { archived, offset, limit: pageSize }
  const profiles = useSWR<{ profiles: Profile[] }>(
    key('profile.list', listInput, !isStrategies && section === 'profiles'),
    () => send<{ profiles: Profile[] }>('profile.list', listInput),
  )
  const exampleProfiles = useSWR<{ profiles: Profile[] }>(
    key(
      'profile.list',
      { limit: 50 },
      !isStrategies && ['preferences', 'examples'].includes(section),
    ),
    () => send<{ profiles: Profile[] }>('profile.list', { limit: 50 }),
  )
  const strategies = useSWR<{ strategies: Strategy[] }>(
    key('strategy.list', listInput, isStrategies),
    () => send<{ strategies: Strategy[] }>('strategy.list', listInput),
  )
  const examples = useSWR<ReturnType<typeof listExamples>>(
    key(
      'example.list',
      { profileId, offset },
      !isStrategies && section === 'examples' && profileId !== 'none',
    ),
    () =>
      send<ReturnType<typeof listExamples>>('example.list', {
        profileId,
        offset,
        limit: pageSize,
      }),
  )
  const preferences = useSWR<ReturnType<typeof listPreferences>>(
    key('preference.list', listInput, !isStrategies && section === 'preferences'),
    () => send<ReturnType<typeof listPreferences>>('preference.list', listInput),
  )
  const feedbackList = useSWR<{
    feedback: { id: string; kind: string; contentId: string; createdAt: string }[]
  }>(key('feedback.list', { offset }, !isStrategies && section === 'feedback'), () =>
    send<{
      feedback: { id: string; kind: string; contentId: string; createdAt: string }[]
    }>('feedback.list', { offset, limit: pageSize }),
  )
  const feedback = useSWR<{ feedback: Feedback }>(
    key(
      'feedback.get',
      { id: feedbackId },
      Boolean(!isStrategies && section === 'feedback' && feedbackId),
    ),
    () => send<{ feedback: Feedback }>('feedback.get', { id: feedbackId }),
  )
  const kind = isStrategies ? 'strategy' : 'profile'
  const versions = useSWR<{ versions: VersionSummary[] }>(
    key(
      kind + '.versions',
      { id: selected },
      Boolean(selected && (isStrategies || section === 'profiles')),
    ),
    () =>
      send<{ versions: VersionSummary[] }>(kind + '.versions', {
        id: selected,
        limit: 50,
      }),
  )
  const version = historyVersion === 'active' ? undefined : Number(historyVersion)
  const profileDetail = useSWR<{ profile: Profile; version: ProfileVersion }>(
    key(
      'profile.get',
      { id: selected, version },
      Boolean(selected && !isStrategies && section === 'profiles'),
    ),
    () =>
      send<{ profile: Profile; version: ProfileVersion }>('profile.get', {
        id: selected,
        version,
      }),
  )
  const strategyDetail = useSWR<{ strategy: Strategy }>(
    key('strategy.get', { id: selected, version }, Boolean(selected && isStrategies)),
    () => send<{ strategy: Strategy }>('strategy.get', { id: selected, version }),
  )
  const profile = profileDetail.data?.profile
  const strategy = strategyDetail.data?.strategy
  const brand = useSWR<{
    guidelines?: { path: string; digest: string; instructions: unknown }
  }>(key('brand.inspect', {}, Boolean(profile?.useBrandGuidelines)), () =>
    send<{ guidelines?: { path: string; digest: string; instructions: unknown } }>(
      'brand.inspect',
    ),
  )
  const assignment = useSWR<{ preference: Preference & { profileIds: string[] } }>(
    key(
      'preference.get',
      { id: selected },
      Boolean(selected && !isStrategies && section === 'preferences'),
    ),
    () =>
      send<{ preference: Preference & { profileIds: string[] } }>('preference.get', {
        id: selected,
      }),
  )
  return {
    profiles,
    exampleProfiles,
    strategies,
    examples,
    preferences,
    feedbackList,
    feedback,
    versions,
    version,
    profileDetail,
    strategyDetail,
    profile,
    strategy,
    brand,
    assignment,
  }
}
