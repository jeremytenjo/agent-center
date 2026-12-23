import { useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { Button } from '../../../../../../components/ui/button'
import {
  writingExampleInput,
  writingPreferenceInput,
  writingProfileInput,
  writingStrategyInput,
  type WritingExampleInput,
  type WritingScope,
} from '../../../../../../schemas/writing.schema'
import type {
  Profile,
  ProfileVersion,
} from '../../../../core/writing/writingProfiles/writingProfiles'
import type { listExamples } from '../../../../core/writing/writingExamples/writingExamples'
import type { listPreferences } from '../../../../core/writing/writingEditorial/writingEditorial'
import { StudioError, StudioSelect, type StudioConfirmation } from '../../StudioControls'
import { writingApi } from '../../studioApi'
import {
  pageSize,
  type Editor,
  type Strategy,
  type Feedback,
  type VersionSummary,
  type Preference,
} from '../writingStudioTypes'
import type { WritingStudioProps } from '../../WritingStudio'

export function useWritingStudio(props: WritingStudioProps) {
  const { mutate } = useSWRConfig()
  const [section, setSection] = useState('profiles')
  const [archived, setArchived] = useState(false)
  const [offset, setOffset] = useState(0)
  const [profileId, setProfileId] = useState('none')
  const [selected, setSelected] = useState<string>()
  const [historyVersion, setHistoryVersion] = useState('active')
  const [editor, setEditor] = useState<{ target?: string; form: Editor }>()
  const [confirmation, setConfirmation] = useState<StudioConfirmation | null>(null)
  const [feedbackId, setFeedbackId] = useState<string>()
  const [assignProfile, setAssignProfile] = useState('none')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [notice, setNotice] = useState('')
  const isStrategies = props.mode === 'strategies'
  const key = (operation: string, input: Record<string, unknown> = {}, enabled = true) =>
    props.active && enabled ? ['studio-writing', props.projectId, operation, input] : null
  const send = <T,>(
    operation: string,
    input: Record<string, unknown> = {},
    projectId = props.projectId,
  ) => writingApi<T>({ projectId, body: { operation, ...input } })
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

  const run = async (operation: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError(undefined)
    setNotice('')
    try {
      await operation()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  const reload = () =>
    mutate(
      (resource) =>
        Array.isArray(resource) &&
        ['studio-writing', 'studio-writing-context'].includes(resource[0]),
    )
  const change = (operation: string, input: Record<string, unknown>, message: string) =>
    void run(async () => {
      await send(operation, input)
      await reload()
      setNotice(message)
    })
  const open = (form: Editor) => {
    setError(undefined)
    setEditor({ target: props.projectId, form })
  }
  const save = () => {
    if (!editor) return
    void run(async () => {
      const { form, target } = editor
      const operation = form.kind + (form.id ? '.update' : '.create')
      if (form.kind === 'profile')
        await send(
          operation,
          {
            id: form.id,
            scope: form.id ? undefined : form.scope,
            expectedVersion: form.expectedVersion,
            input: writingProfileInput.parse(form.value),
          },
          target,
        )
      if (form.kind === 'strategy')
        await send(
          operation,
          { id: form.id, input: writingStrategyInput.parse(form.value) },
          target,
        )
      if (form.kind === 'example')
        await send(
          operation,
          {
            id: form.id,
            profileId: form.profile.id,
            expectedVersion: form.id ? form.profile.activeVersion : undefined,
            input: writingExampleInput.parse(form.value),
          },
          target,
        )
      if (form.kind === 'preference')
        await send(
          operation,
          {
            id: form.id,
            scope: form.id ? undefined : form.scope,
            input: writingPreferenceInput.parse(form.value),
          },
          target,
        )
      setEditor(undefined)
      await reload()
      setNotice('Saved.')
    })
  }
  const exportProfile = (item: Profile) =>
    void run(async () => {
      const result = await send<{ profile: unknown }>('profile.export', {
        id: item.id,
        version,
      })
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(result.profile, null, 2)], { type: 'application/json' }),
      )
      const link = document.createElement('a')
      link.href = url
      link.download = 'writing-profile.json'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
  const choose = (id: string) => {
    setSelected(id)
    setHistoryVersion('active')
    setError(undefined)
  }
  const pageNavigation = (length: number) =>
    (offset > 0 || length >= pageSize) && (
      <div className='flex gap-2'>
        <Button
          size='sm'
          variant='outline'
          disabled={!offset}
          onClick={() => setOffset(Math.max(0, offset - pageSize))}
        >
          Previous
        </Button>
        <Button
          size='sm'
          variant='outline'
          disabled={length < pageSize}
          onClick={() => setOffset(offset + pageSize)}
        >
          Next
        </Button>
      </div>
    )
  const profileOptions = [
    { value: 'none', label: 'Select a profile' },
    ...(exampleProfiles.data?.profiles.map((item) => ({
      value: item.id,
      label: item.name + (item.scope === 'personal' ? ' · Personal' : ' · Project brand'),
    })) ?? []),
  ]
  const chosenProfile = exampleProfiles.data?.profiles.find(
    (item) => item.id === profileId,
  )
  const newProfile = (scope: WritingScope) =>
    open({
      kind: 'profile',
      scope,
      value: writingProfileInput.parse({ name: 'Untitled profile' }),
    })
  const newStrategy = () =>
    open({
      kind: 'strategy',
      value: writingStrategyInput.parse({ name: 'Untitled strategy', format: 'article' }),
    })
  const editExample = (id: string) => {
    if (!chosenProfile) return
    void run(async () => {
      const result = await send<{
        example: WritingExampleInput & {
          id: string
          revision: number
          createdAt: string
          updatedAt: string
        }
      }>('example.get', { id, profileId: chosenProfile.id })
      const {
        id: _id,
        revision: _revision,
        createdAt: _created,
        updatedAt: _updated,
        ...value
      } = result.example
      open({ kind: 'example', profile: chosenProfile, id, value })
    })
  }
  const renderHistory = () => (
    <>
      <StudioSelect
        label='Version'
        value={historyVersion}
        onChange={setHistoryVersion}
        options={[
          { value: 'active', label: 'Active version' },
          ...(versions.data?.versions.map((item) => ({
            value: String(item.version),
            label:
              'v' + item.version + ' · ' + new Date(item.createdAt).toLocaleDateString(),
          })) ?? []),
        ]}
      />
      <StudioError
        error={versions.error ?? strategyDetail.error ?? profileDetail.error}
      />
    </>
  )
  return {
    isStrategies,
    editor,
    error,
    notice,
    section,
    setSection,
    setOffset,
    setSelected,
    setError,
    archived,
    setArchived,
    newProfile,
    busy,
    run,
    send,
    reload,
    setNotice,
    profiles,
    selected,
    choose,
    pageNavigation,
    profile,
    profileDetail,
    renderHistory,
    brand,
    version,
    setConfirmation,
    change,
    open,
    exportProfile,
    profileId,
    setProfileId,
    profileOptions,
    chosenProfile,
    exampleProfiles,
    examples,
    editExample,
    preferences,
    assignment,
    setAssignProfile,
    assignProfile,
    feedbackList,
    feedback,
    feedbackId,
    setFeedbackId,
    newStrategy,
    strategies,
    strategy,
    setEditor,
    save,
    confirmation,
  }
}

export type WritingStudioModel = ReturnType<typeof useWritingStudio>
