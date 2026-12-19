import { useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { Button } from '../../../../components/ui/button'
import { Badge } from '../../../../components/ui/badge'
import {
  FileTextIcon,
  MessageSquareIcon,
  PenLineIcon,
  SlidersHorizontalIcon,
} from 'lucide-react'
import { WritingStudioListSkeleton } from './WritingStudioSkeleton/WritingStudioSkeleton'
import { EmptyState } from '../../../../components/ui/Ui'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../../components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import {
  writingExampleInput,
  writingPreferenceInput,
  writingProfileInput,
  writingStrategyInput,
  type WritingExampleInput,
  type WritingPreferenceInput,
  type WritingProfileInput,
  type WritingScope,
  type WritingStrategyInput,
} from '../../../../schemas/writing.schema'
import type {
  Profile,
  ProfileVersion,
} from '../../core/writing/writingProfiles/writingProfiles'
import type { listExamples } from '../../core/writing/writingExamples/writingExamples'
import type {
  listPreferences,
  readFeedback,
} from '../../core/writing/writingEditorial/writingEditorial'
import {
  StudioConfirm,
  StudioError,
  StudioSection,
  StudioSelect,
  type StudioConfirmation,
} from './StudioControls'
import { ExampleForm, PreferenceForm, ProfileForm, StrategyForm } from './WritingForms'
import { writingApi, type StudioProject } from './studioApi'

type Strategy = {
  id: string
  version?: number
  activeVersion: number
  archived: boolean
  config: WritingStrategyInput
}
type Preference = ReturnType<typeof listPreferences>['preferences'][number]
type Editor =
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
type Feedback = ReturnType<typeof readFeedback>['feedback']
type VersionSummary = { version: number; createdAt: string; brandDigest?: string }
const pageSize = 20
const sections = [
  { id: 'profiles', label: 'Profiles' },
  { id: 'examples', label: 'Writing Examples' },
  { id: 'preferences', label: 'Editorial Preferences' },
  { id: 'feedback', label: 'Feedback' },
]

export function WritingStudio(props: {
  mode: 'profiles' | 'strategies'
  active: boolean
  projectId?: string
  projects: StudioProject[]
}) {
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

  return (
    <div className='flex flex-col gap-3 p-3'>
      <h2 className='font-medium'>
        {isStrategies ? 'Content Strategies' : 'Writing Profiles'}
      </h2>
      <StudioError error={editor ? undefined : error} />
      {notice && (
        <p className='text-xs text-muted-foreground' role='status'>
          {notice}
        </p>
      )}
      <Tabs
        value={isStrategies ? 'strategies' : section}
        onValueChange={(value) => {
          setSection(value)
          setOffset(0)
          setSelected(undefined)
          setError(undefined)
        }}
      >
        {!isStrategies && (
          <div className='overflow-x-auto'>
            <TabsList variant='line' aria-label='Writing management'>
              {sections.map((item) => (
                <TabsTrigger key={item.id} value={item.id}>
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        )}
        {(isStrategies || section === 'profiles' || section === 'preferences') && (
          <div className='w-44'>
            <StudioSelect
              label='Visibility'
              value={archived ? 'all' : 'active'}
              onChange={(value) => {
                setArchived(value === 'all')
                setOffset(0)
              }}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'all', label: 'Include archived' },
              ]}
            />
          </div>
        )}
        <TabsContent value='profiles' className='flex flex-col gap-3'>
          <div className='flex flex-wrap gap-2'>
            <Button size='sm' onClick={() => newProfile('personal')}>
              New personal profile
            </Button>
            <Button
              size='sm'
              variant='outline'
              disabled={!props.projectId}
              onClick={() => newProfile('project-brand')}
            >
              New project brand profile
            </Button>
            <label className='flex flex-wrap items-center gap-2 text-xs'>
              Import portable profile
              <input
                type='file'
                accept='.json,application/json'
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file)
                    void run(async () => {
                      if (file.size > 2 * 1024 * 1024)
                        throw new Error('Choose a portable profile under 2 MiB.')
                      await send('profile.import', {
                        input: JSON.parse(await file.text()),
                      })
                      await reload()
                      setNotice('Profile imported.')
                    })
                }}
              />
            </label>
          </div>
          <StudioError error={profiles.error} />
          {profiles.isLoading && <WritingStudioListSkeleton kind='rows' />}
          {profiles.data && !profiles.data.profiles.length && (
            <EmptyState
              icon={<PenLineIcon />}
              title='No writing profiles'
              body='Start with a name and add voice guidance when you need it.'
            />
          )}
          {profiles.data?.profiles.map((item) => (
            <Button
              key={item.id}
              size='sm'
              variant={selected === item.id ? 'secondary' : 'ghost'}
              className='justify-start'
              onClick={() => choose(item.id)}
            >
              {item.name}
              <Badge variant='outline'>
                {item.scope === 'personal' ? 'Personal' : 'Project brand'}
              </Badge>
              {item.isDefault && <Badge variant='outline'>Default</Badge>}
              {item.archived && <Badge variant='outline'>Archived</Badge>}
            </Button>
          ))}
          {pageNavigation(profiles.data?.profiles.length ?? 0)}
          {profile && profileDetail.data && (
            <div className='flex flex-col gap-3 border-t pt-3'>
              <h3 className='font-medium'>{profile.name}</h3>
              {renderHistory()}
              {profile.useBrandGuidelines && (
                <StudioSection title='Repository brand guidelines'>
                  <StudioError error={brand.error} />
                  <p>
                    <code>
                      {brand.data?.guidelines?.path ?? 'content/brand-guidelines.md'}
                    </code>{' '}
                    supplies the authoritative brand voice.
                  </p>
                  {brand.data?.guidelines && (
                    <p className='break-all text-xs text-muted-foreground'>
                      Digest · {brand.data.guidelines.digest}
                    </p>
                  )}
                </StudioSection>
              )}
              {version !== undefined && (
                <StudioSection title='Historical voice instructions' open>
                  <pre className='whitespace-pre-wrap break-words text-xs'>
                    {JSON.stringify(
                      profileDetail.data.version.config.instructions,
                      null,
                      2,
                    )}
                  </pre>
                  <p className='text-xs text-muted-foreground'>
                    Deriving a new version restores historical voice instructions and
                    retains current preference assignments and writing examples.
                  </p>
                  <Button
                    size='sm'
                    variant='outline'
                    disabled={busy || profile.archived}
                    onClick={() =>
                      setConfirmation({
                        title: 'Derive active instructions?',
                        message:
                          'Restore the selected historical voice instructions while retaining current preference assignments and writing examples.',
                        action: 'Derive version',
                        confirm: () =>
                          change(
                            'profile.derive',
                            {
                              id: profile.id,
                              version,
                              expectedVersion: profile.activeVersion,
                            },
                            'Derived a new active profile version.',
                          ),
                      })
                    }
                  >
                    Derive active instructions
                  </Button>
                </StudioSection>
              )}
              <div className='flex flex-wrap gap-2'>
                <Button
                  size='sm'
                  variant='outline'
                  disabled={busy || profile.archived}
                  onClick={() =>
                    open({
                      kind: 'profile',
                      id: profile.id,
                      expectedVersion: profile.activeVersion,
                      scope: profile.scope,
                      value: {
                        name: profile.name,
                        description: profile.description,
                        instructions: profile.instructions,
                        useBrandGuidelines: profile.useBrandGuidelines,
                      },
                    })
                  }
                >
                  Edit profile
                </Button>
                {profile.scope === 'personal' && (
                  <Button
                    size='sm'
                    variant='outline'
                    disabled={busy || profile.isDefault || profile.archived}
                    onClick={() =>
                      change(
                        'profile.default',
                        { id: profile.id },
                        'Default personal profile updated.',
                      )
                    }
                  >
                    Set personal default
                  </Button>
                )}
                <Button
                  size='sm'
                  variant='outline'
                  disabled={busy}
                  onClick={() =>
                    change(
                      profile.archived ? 'profile.restore' : 'profile.archive',
                      { id: profile.id },
                      profile.archived ? 'Profile restored.' : 'Profile archived.',
                    )
                  }
                >
                  {profile.archived ? 'Restore profile' : 'Archive profile'}
                </Button>
                <Button
                  size='sm'
                  variant='outline'
                  disabled={busy}
                  onClick={() => exportProfile(profile)}
                >
                  Export portable profile
                </Button>
                <Button
                  size='sm'
                  variant='destructive'
                  disabled={busy}
                  onClick={() =>
                    setConfirmation({
                      title: 'Delete writing profile?',
                      message:
                        'The profile and its private versions and examples will be removed from the current library. Existing exported files and backups can retain copies.',
                      action: 'Delete profile',
                      confirm: () =>
                        void run(async () => {
                          await send('profile.delete', { id: profile.id, confirm: true })
                          setSelected(undefined)
                          await reload()
                        }),
                    })
                  }
                >
                  Delete profile
                </Button>
              </div>
            </div>
          )}
        </TabsContent>
        <TabsContent value='examples' className='flex flex-col gap-3'>
          <div className='flex flex-wrap items-end gap-2'>
            <div className='w-60'>
              <StudioSelect
                label='Writing profile'
                value={profileId}
                onChange={(value) => {
                  setProfileId(value)
                  setOffset(0)
                }}
                options={profileOptions}
              />
            </div>
            <Button
              size='sm'
              disabled={!chosenProfile || busy}
              onClick={() =>
                chosenProfile &&
                open({
                  kind: 'example',
                  profile: chosenProfile,
                  value: {
                    title: '',
                    text: '',
                    format: 'article',
                    classification: 'user-authored',
                    audience: [],
                    tags: [],
                    notes: '',
                    likes: [],
                    dislikes: [],
                  },
                })
              }
            >
              Add writing example
            </Button>
          </div>
          <StudioError error={exampleProfiles.error ?? examples.error} />
          {examples.isLoading && <WritingStudioListSkeleton kind='examples' />}
          {(!chosenProfile || (examples.data && !examples.data.examples.length)) && (
            <EmptyState
              icon={<FileTextIcon />}
              title={chosenProfile ? 'No writing examples' : 'Select a writing profile'}
              body='Paste your writing or import a text file. Add attribution for external inspiration.'
            />
          )}
          {examples.data?.examples.map((item) => (
            <div
              key={item.id}
              className='flex flex-wrap items-center gap-2 border-b pb-2'
            >
              <Button size='sm' variant='ghost' onClick={() => editExample(item.id)}>
                {item.title}
              </Button>
              <Badge variant='outline'>
                {item.classification === 'user-authored'
                  ? 'My writing'
                  : 'External inspiration'}
              </Badge>
              <span className='text-xs text-muted-foreground'>
                {item.originalAuthor} {item.format}
              </span>
              <Button
                size='xs'
                variant='outline'
                className='ml-auto'
                disabled={busy}
                onClick={() =>
                  setConfirmation({
                    title: 'Delete writing example?',
                    message:
                      'This example will be removed from the writing profile and its historical versions.',
                    action: 'Delete example',
                    confirm: () =>
                      change(
                        'example.delete',
                        { profileId, id: item.id, confirm: true },
                        'Example deleted.',
                      ),
                  })
                }
              >
                Delete example
              </Button>
            </div>
          ))}
          {pageNavigation(examples.data?.examples.length ?? 0)}
        </TabsContent>
        <TabsContent value='preferences' className='flex flex-col gap-3'>
          <div className='flex flex-wrap gap-2'>
            {(['personal', 'project-brand'] as const).map((scope) => (
              <Button
                key={scope}
                size='sm'
                variant='outline'
                disabled={scope === 'project-brand' && !props.projectId}
                onClick={() =>
                  open({
                    kind: 'preference',
                    scope,
                    value: {
                      rule: { instruction: '' },
                      intent: 'flexible',
                      formats: [],
                      enabled: true,
                    },
                  })
                }
              >
                {scope === 'personal'
                  ? 'New personal preference'
                  : 'New brand preference'}
              </Button>
            ))}
          </div>
          <StudioError
            error={preferences.error ?? exampleProfiles.error ?? assignment.error}
          />
          {preferences.data && !preferences.data.preferences.length && (
            <EmptyState
              icon={<SlidersHorizontalIcon />}
              title='No editorial preferences'
              body='Add a preference or approve an existing suggestion from Feedback.'
            />
          )}
          {preferences.data?.preferences.map((item) => (
            <div
              key={item.id}
              className='flex flex-wrap items-center gap-2 border-b pb-2'
            >
              <Button
                size='sm'
                variant={selected === item.id ? 'secondary' : 'ghost'}
                className='h-auto whitespace-normal'
                onClick={() => {
                  choose(item.id)
                  setAssignProfile('none')
                }}
              >
                {item.config.rule.instruction}
              </Button>
              <Badge variant='outline'>{item.config.intent}</Badge>
              <Badge variant='outline'>
                {item.archived
                  ? 'Archived'
                  : item.config.enabled
                    ? 'Enabled'
                    : 'Disabled'}
              </Badge>
            </div>
          ))}
          {pageNavigation(preferences.data?.preferences.length ?? 0)}
          {assignment.data && (
            <div className='flex flex-col gap-3 border-t pt-3'>
              <h3 className='font-medium'>
                {assignment.data.preference.config.rule.instruction}
              </h3>
              <StudioSelect
                label='Assign to profile'
                value={assignProfile}
                options={profileOptions}
                onChange={setAssignProfile}
              />
              <p className='text-xs text-muted-foreground'>
                Assigned profiles ·{' '}
                {assignment.data.preference.profileIds
                  .map(
                    (id) =>
                      exampleProfiles.data?.profiles.find((item) => item.id === id)
                        ?.name ?? id,
                  )
                  .join(', ') || 'None'}
              </p>
              <div className='flex flex-wrap gap-2'>
                <Button
                  size='sm'
                  variant='outline'
                  disabled={busy || assignProfile === 'none'}
                  onClick={() => {
                    const item = assignment.data?.preference
                    if (item)
                      change(
                        'preference.assign',
                        {
                          id: item.id,
                          profileId: assignProfile,
                          assigned: !item.profileIds.includes(assignProfile),
                        },
                        'Profile assignment updated.',
                      )
                  }}
                >
                  {assignment.data.preference.profileIds.includes(assignProfile)
                    ? 'Remove assignment'
                    : 'Assign preference'}
                </Button>
                <Button
                  size='sm'
                  variant='outline'
                  onClick={() => {
                    const item = assignment.data?.preference
                    if (item)
                      open({
                        kind: 'preference',
                        id: item.id,
                        scope: item.projectId ? 'project-brand' : 'personal',
                        value: item.config,
                      })
                  }}
                >
                  Edit preference
                </Button>
                <Button
                  size='sm'
                  variant='outline'
                  disabled={busy}
                  onClick={() => {
                    const item = assignment.data?.preference
                    if (item)
                      change(
                        item.archived ? 'preference.restore' : 'preference.archive',
                        { id: item.id },
                        'Preference lifecycle updated.',
                      )
                  }}
                >
                  {assignment.data.preference.archived
                    ? 'Restore preference'
                    : 'Archive preference'}
                </Button>
              </div>
            </div>
          )}
        </TabsContent>
        <TabsContent value='feedback' className='flex flex-col gap-3'>
          <StudioError error={feedbackList.error ?? feedback.error} />
          {feedbackList.data && !feedbackList.data.feedback.length && (
            <EmptyState
              icon={<MessageSquareIcon />}
              title='No editorial feedback'
              body='Recorded feedback and suggestions for this project will appear here.'
            />
          )}
          {feedbackList.data?.feedback.map((item) => (
            <Button
              key={item.id}
              size='sm'
              variant={feedbackId === item.id ? 'secondary' : 'ghost'}
              className='justify-start'
              onClick={() => setFeedbackId(item.id)}
            >
              {item.kind} · {item.contentId} ·{' '}
              {new Date(item.createdAt).toLocaleDateString()}
            </Button>
          ))}
          {pageNavigation(feedbackList.data?.feedback.length ?? 0)}
          {feedback.data && (
            <div className='flex flex-col gap-3 border-t pt-3'>
              <Badge variant='outline' className='self-start'>
                {feedback.data.feedback.kind}
              </Badge>
              <p>{feedback.data.feedback.feedback}</p>
              <StudioSection title='Original and edited references'>
                <pre className='whitespace-pre-wrap break-words text-xs'>
                  {JSON.stringify(
                    {
                      original: feedback.data.feedback.generated,
                      edited: feedback.data.feedback.edited,
                    },
                    null,
                    2,
                  )}
                </pre>
              </StudioSection>
              {feedback.data.feedback.suggestions.map((item) => (
                <StudioSection key={item.id} title={item.config.rule.instruction} open>
                  <p>
                    {item.config.intent} ·{' '}
                    {item.config.formats.join(', ') || 'All formats'}
                  </p>
                  <Badge variant='outline' className='self-start'>
                    {item.status}
                  </Badge>
                  {item.status === 'pending' && (
                    <div className='flex gap-2'>
                      {(['approved', 'rejected'] as const).map((decision) => (
                        <Button
                          key={decision}
                          size='sm'
                          variant='outline'
                          disabled={busy}
                          onClick={() =>
                            setConfirmation({
                              title:
                                decision === 'approved'
                                  ? 'Approve suggested preference?'
                                  : 'Reject suggested preference?',
                              message: item.config.rule.instruction,
                              action:
                                decision === 'approved'
                                  ? 'Approve preference'
                                  : 'Reject suggestion',
                              confirm: () =>
                                change(
                                  'suggestion.review',
                                  { feedbackId, id: item.id, decision, confirm: true },
                                  'Suggestion reviewed.',
                                ),
                            })
                          }
                        >
                          {decision === 'approved' ? 'Approve' : 'Reject'}
                        </Button>
                      ))}
                    </div>
                  )}
                </StudioSection>
              ))}
            </div>
          )}
        </TabsContent>
        <TabsContent value='strategies' className='flex flex-col gap-3'>
          <Button size='sm' className='self-start' onClick={newStrategy}>
            New content strategy
          </Button>
          <p className='text-xs text-muted-foreground'>
            Strategies guide format, audience and destination. Use the writing profile to
            set the voice.
          </p>
          <StudioError error={strategies.error} />
          {strategies.isLoading && <WritingStudioListSkeleton kind='rows' />}
          {strategies.data?.strategies.map((item) => (
            <Button
              key={item.id}
              size='sm'
              variant={selected === item.id ? 'secondary' : 'ghost'}
              className='justify-start'
              onClick={() => choose(item.id)}
            >
              {item.config.name}
              <Badge variant='outline'>{item.config.format}</Badge>
              {item.config.destination && (
                <Badge variant='outline'>{item.config.destination}</Badge>
              )}
              {item.archived && <Badge variant='outline'>Archived</Badge>}
            </Button>
          ))}
          {pageNavigation(strategies.data?.strategies.length ?? 0)}
          {strategy && (
            <div className='flex flex-col gap-3 border-t pt-3'>
              <h3 className='font-medium'>{strategy.config.name}</h3>
              {renderHistory()}
              <p>{strategy.config.description}</p>
              {version !== undefined && (
                <pre className='whitespace-pre-wrap break-words text-xs'>
                  {JSON.stringify(strategy.config, null, 2)}
                </pre>
              )}
              <div className='flex flex-wrap gap-2'>
                <Button
                  size='sm'
                  variant='outline'
                  disabled={strategy.archived || version !== undefined}
                  onClick={() =>
                    open({ kind: 'strategy', id: strategy.id, value: strategy.config })
                  }
                >
                  Edit strategy
                </Button>
                <Button
                  size='sm'
                  variant='outline'
                  disabled={busy}
                  onClick={() =>
                    change(
                      strategy.archived ? 'strategy.restore' : 'strategy.archive',
                      { id: strategy.id },
                      strategy.archived ? 'Strategy restored.' : 'Strategy archived.',
                    )
                  }
                >
                  {strategy.archived ? 'Restore strategy' : 'Archive strategy'}
                </Button>
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>
      <Dialog
        open={Boolean(editor)}
        onOpenChange={(openDialog) => {
          if (!openDialog && !busy)
            setConfirmation({
              title: 'Discard form changes?',
              message: 'Changes in this form will be lost.',
              action: 'Discard form',
              confirm: () => setEditor(undefined),
            })
        }}
      >
        <DialogContent className='max-h-[85vh] overflow-auto sm:max-w-xl'>
          <DialogHeader>
            <DialogTitle>
              {editor?.form.id ? 'Edit' : 'Create'}{' '}
              {editor?.form.kind === 'example'
                ? 'writing example'
                : editor?.form.kind === 'preference'
                  ? 'editorial preference'
                  : editor?.form.kind === 'strategy'
                    ? 'content strategy'
                    : editor?.form.scope === 'project-brand'
                      ? 'project brand profile'
                      : 'personal writing profile'}
            </DialogTitle>
            <DialogDescription>
              {editor?.target
                ? (props.projects.find((item) => item.projectId === editor.target)
                    ?.name ?? 'Selected project')
                : 'Current project'}
            </DialogDescription>
          </DialogHeader>
          {editor && (
            <form
              className='flex flex-col gap-3'
              onSubmit={(event) => {
                event.preventDefault()
                save()
              }}
            >
              {editor.form.kind === 'profile' && (
                <ProfileForm
                  value={editor.form.value}
                  brand={editor.form.scope === 'project-brand'}
                  onChange={(value) =>
                    setEditor({
                      ...editor,
                      form: {
                        ...editor.form,
                        kind: 'profile',
                        scope:
                          editor.form.kind === 'profile' ? editor.form.scope : 'personal',
                        value,
                      },
                    })
                  }
                />
              )}
              {editor.form.kind === 'strategy' && (
                <StrategyForm
                  value={editor.form.value}
                  onChange={(value) =>
                    setEditor({
                      ...editor,
                      form: { ...editor.form, kind: 'strategy', value },
                    })
                  }
                />
              )}
              {editor.form.kind === 'preference' && (
                <PreferenceForm
                  value={editor.form.value}
                  onChange={(value) =>
                    setEditor({
                      ...editor,
                      form: {
                        ...editor.form,
                        kind: 'preference',
                        scope:
                          editor.form.kind === 'preference'
                            ? editor.form.scope
                            : 'personal',
                        value,
                      },
                    })
                  }
                />
              )}
              {editor.form.kind === 'example' && (
                <ExampleForm
                  value={editor.form.value}
                  projects={props.projects}
                  personal={editor.form.profile.scope === 'personal'}
                  onChange={(value) => {
                    if (editor.form.kind === 'example')
                      setEditor({ ...editor, form: { ...editor.form, value } })
                  }}
                />
              )}
              <StudioError error={error} />
              <DialogFooter>
                <Button type='submit' disabled={busy}>
                  Save
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <StudioConfirm confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </div>
  )
}
