import { WritingStudioDialogs } from './WritingStudioModel/WritingStudioDialogs/WritingStudioDialogs'
import { Button } from '../../../../components/ui/button'
import { Badge } from '../../../../components/ui/badge'
import {
  FileTextIcon,
  MessageCircleMoreIcon,
  PenLineIcon,
  SlidersHorizontalIcon,
} from 'lucide-react'
import { WritingStudioListSkeleton } from './WritingStudioSkeleton/WritingStudioSkeleton'
import { EmptyState } from '../../../../components/ui/Ui'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../../components/ui/tabs'
import { StudioError, StudioSection, StudioSelect } from './StudioControls'
import { type StudioProject } from './studioApi'
import { sections } from './WritingStudioModel/writingStudioTypes'

import { useWritingStudio } from './WritingStudioModel/useWritingStudio/useWritingStudio'

export type WritingStudioProps = {
  mode: 'profiles' | 'strategies'
  active: boolean
  projectId?: string
  projects: StudioProject[]
}

export function WritingStudio(props: WritingStudioProps) {
  const writingStudio = useWritingStudio(props)
  const {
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
  } = writingStudio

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
              icon={<MessageCircleMoreIcon />}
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
      <WritingStudioDialogs projects={props.projects} model={writingStudio} />
    </div>
  )
}
