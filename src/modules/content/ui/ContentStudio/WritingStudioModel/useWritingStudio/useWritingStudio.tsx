import { useState } from 'react'
import { useSWRConfig } from 'swr'
import { Button } from '../../../../../../components/ui/button'
import {
  writingExampleInput,
  writingPreferenceInput,
  writingProfileInput,
  writingStrategyInput,
  type WritingExampleInput,
  type WritingScope,
} from '../../../../../../schemas/writing.schema'
import type { Profile } from '../../../../core/writing/writingProfiles/writingProfiles'
import { StudioError, StudioSelect, type StudioConfirmation } from '../../StudioControls'
import { writingApi } from '../../studioApi'
import { pageSize, type Editor, type VersionSummary } from '../writingStudioTypes'
import type { WritingStudioProps } from '../../WritingStudio'
import { useWritingResources } from './useWritingResources/useWritingResources'

type WritingSend = <T>(
  operation: string,
  input?: Record<string, unknown>,
  projectId?: string,
) => Promise<T>

/** Creates or updates the profile, strategy, example or preference in the editor. */
async function saveEditorForm(props: {
  form: Editor
  target?: string
  send: WritingSend
}): Promise<void> {
  const { form } = props
  const operation = form.kind + (form.id ? '.update' : '.create')
  if (form.kind === 'profile')
    await props.send(
      operation,
      {
        id: form.id,
        scope: form.id ? undefined : form.scope,
        expectedVersion: form.expectedVersion,
        input: writingProfileInput.parse(form.value),
      },
      props.target,
    )
  if (form.kind === 'strategy')
    await props.send(
      operation,
      { id: form.id, input: writingStrategyInput.parse(form.value) },
      props.target,
    )
  if (form.kind === 'example')
    await props.send(
      operation,
      {
        id: form.id,
        profileId: form.profile.id,
        expectedVersion: form.id ? form.profile.activeVersion : undefined,
        input: writingExampleInput.parse(form.value),
      },
      props.target,
    )
  if (form.kind === 'preference')
    await props.send(
      operation,
      {
        id: form.id,
        scope: form.id ? undefined : form.scope,
        input: writingPreferenceInput.parse(form.value),
      },
      props.target,
    )
}

function downloadJson(props: { value: unknown; filename: string }): void {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(props.value, null, 2)], { type: 'application/json' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = props.filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** An example's editable fields, without its stored id, revision and timestamps. */
async function loadExampleValue(props: {
  send: WritingSend
  id: string
  profileId: string
}): Promise<WritingExampleInput> {
  const result = await props.send<{
    example: WritingExampleInput & {
      id: string
      revision: number
      createdAt: string
      updatedAt: string
    }
  }>('example.get', { id: props.id, profileId: props.profileId })
  const {
    id: _id,
    revision: _revision,
    createdAt: _created,
    updatedAt: _updated,
    ...value
  } = result.example
  return value
}

function profileOptionsFor(props: { profiles: Profile[] | undefined }) {
  return [
    { value: 'none', label: 'Select a profile' },
    ...(props.profiles?.map((item) => ({
      value: item.id,
      label: item.name + (item.scope === 'personal' ? ' · Personal' : ' · Project brand'),
    })) ?? []),
  ]
}

function PageNavigation(props: {
  offset: number
  length: number
  setOffset: (offset: number) => void
}) {
  const { offset, length, setOffset } = props
  return (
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
  )
}

function VersionHistory(props: {
  historyVersion: string
  setHistoryVersion: (version: string) => void
  versions: VersionSummary[] | undefined
  error: unknown
}) {
  const { historyVersion, setHistoryVersion } = props
  return (
    <>
      <StudioSelect
        label='Version'
        value={historyVersion}
        onChange={setHistoryVersion}
        options={[
          { value: 'active', label: 'Active version' },
          ...(props.versions?.map((item) => ({
            value: String(item.version),
            label:
              'v' + item.version + ' · ' + new Date(item.createdAt).toLocaleDateString(),
          })) ?? []),
        ]}
      />
      <StudioError error={props.error} />
    </>
  )
}

/** Runs one studio operation at a time and reports its error or notice. */
function useStudioRun() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [notice, setNotice] = useState('')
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
  return { busy, error, setError, notice, setNotice, run }
}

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
  const { busy, error, setError, notice, setNotice, run } = useStudioRun()
  const isStrategies = props.mode === 'strategies'
  const key = (operation: string, input: Record<string, unknown> = {}, enabled = true) =>
    props.active && enabled ? ['studio-writing', props.projectId, operation, input] : null
  const send = <T,>(
    operation: string,
    input: Record<string, unknown> = {},
    projectId = props.projectId,
  ) => writingApi<T>({ projectId, body: { operation, ...input } })
  const resources = useWritingResources({
    key,
    send,
    isStrategies,
    section,
    archived,
    offset,
    profileId,
    feedbackId,
    selected,
    historyVersion,
  })
  const { exampleProfiles, versions, version, profileDetail, strategyDetail } = resources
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
      await saveEditorForm({ form: editor.form, target: editor.target, send })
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
      downloadJson({ value: result.profile, filename: 'writing-profile.json' })
    })
  const choose = (id: string) => {
    setSelected(id)
    setHistoryVersion('active')
    setError(undefined)
  }
  const pageNavigation = (length: number) => (
    <PageNavigation offset={offset} length={length} setOffset={setOffset} />
  )
  const profileOptions = profileOptionsFor({ profiles: exampleProfiles.data?.profiles })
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
      const value = await loadExampleValue({ send, id, profileId: chosenProfile.id })
      open({ kind: 'example', profile: chosenProfile, id, value })
    })
  }
  const renderHistory = () => (
    <VersionHistory
      historyVersion={historyVersion}
      setHistoryVersion={setHistoryVersion}
      versions={versions.data?.versions}
      error={versions.error ?? strategyDetail.error ?? profileDetail.error}
    />
  )
  return {
    ...resources,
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
    selected,
    choose,
    pageNavigation,
    renderHistory,
    setConfirmation,
    change,
    open,
    exportProfile,
    profileId,
    setProfileId,
    profileOptions,
    chosenProfile,
    editExample,
    setAssignProfile,
    assignProfile,
    feedbackId,
    setFeedbackId,
    newStrategy,
    setEditor,
    save,
    confirmation,
  }
}

export type WritingStudioModel = ReturnType<typeof useWritingStudio>
