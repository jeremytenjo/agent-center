import { Button } from '../../../../../components/ui/button'
import { Badge } from '../../../../../components/ui/badge'
import { SlidersHorizontalIcon } from 'lucide-react'
import { EmptyState } from '../../../../../components/ui/Ui'
import { TabsContent } from '../../../../../components/ui/tabs'
import { StudioError, StudioSelect } from '../StudioControls'
import type { WritingStudioModel } from '../WritingStudioModel/useWritingStudio/useWritingStudio'

/** The selected preference: its profile assignment, edit and archive actions. */
function PreferenceAssignment(props: { writingStudio: WritingStudioModel }) {
  const {
    busy,
    change,
    open,
    profileOptions,
    exampleProfiles,
    assignment,
    setAssignProfile,
    assignProfile,
  } = props.writingStudio
  if (!assignment.data) return null
  return (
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
              exampleProfiles.data?.profiles.find((item) => item.id === id)?.name ?? id,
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
  )
}

/** Learned writing preferences and the profile assignment for this project. */
export function WritingPreferencesTab(props: {
  writingStudio: WritingStudioModel
  projectId?: string
}) {
  const {
    selected,
    choose,
    pageNavigation,
    open,
    exampleProfiles,
    preferences,
    assignment,
    setAssignProfile,
  } = props.writingStudio
  return (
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
            {scope === 'personal' ? 'New personal preference' : 'New brand preference'}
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
        <div key={item.id} className='flex flex-wrap items-center gap-2 border-b pb-2'>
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
            {item.archived ? 'Archived' : item.config.enabled ? 'Enabled' : 'Disabled'}
          </Badge>
        </div>
      ))}
      {pageNavigation(preferences.data?.preferences.length ?? 0)}
      {assignment.data && <PreferenceAssignment writingStudio={props.writingStudio} />}
    </TabsContent>
  )
}
