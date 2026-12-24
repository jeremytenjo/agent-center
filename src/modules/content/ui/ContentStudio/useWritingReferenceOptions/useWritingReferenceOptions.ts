import useSWR from 'swr'
import { writingApi } from '../studioApi'

/** The writing profiles and strategies an entry can reference, with the chosen one's versions. */
export function useWritingReferenceOptions(props: {
  projectId: string
  active: boolean
  writingProfile?: string | null
  contentStrategy?: string | null
}) {
  const profiles = useSWR<{
    profiles: { id: string; name: string; scope: string; archived: boolean }[]
  }>(props.active ? ['studio-writing', props.projectId, 'profile.list'] : null, () =>
    writingApi({
      projectId: props.projectId,
      body: { operation: 'profile.list', archived: true, limit: 50 },
    }),
  )
  const strategies = useSWR<{
    strategies: { id: string; config: { name: string }; archived: boolean }[]
  }>(props.active ? ['studio-writing', props.projectId, 'strategy.list'] : null, () =>
    writingApi({
      projectId: props.projectId,
      body: { operation: 'strategy.list', archived: true, limit: 50 },
    }),
  )
  const profileVersions = useSWR<{ versions: { version: number }[] }>(
    props.active && props.writingProfile
      ? ['studio-writing', props.projectId, 'profile.versions', props.writingProfile]
      : null,
    () =>
      writingApi({
        projectId: props.projectId,
        body: {
          operation: 'profile.versions',
          id: props.writingProfile,
          limit: 50,
        },
      }),
  )
  const strategyVersions = useSWR<{ versions: { version: number }[] }>(
    props.active && props.contentStrategy
      ? ['studio-writing', props.projectId, 'strategy.versions', props.contentStrategy]
      : null,
    () =>
      writingApi({
        projectId: props.projectId,
        body: {
          operation: 'strategy.versions',
          id: props.contentStrategy,
          limit: 50,
        },
      }),
  )
  return { profiles, strategies, profileVersions, strategyVersions }
}
