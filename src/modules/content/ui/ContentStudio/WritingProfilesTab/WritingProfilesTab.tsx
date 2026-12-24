import { Button } from '../../../../../components/ui/button'
import { Badge } from '../../../../../components/ui/badge'
import { PenLineIcon } from 'lucide-react'
import { WritingStudioListSkeleton } from '../WritingStudioSkeleton/WritingStudioSkeleton'
import { EmptyState } from '../../../../../components/ui/Ui'
import { TabsContent } from '../../../../../components/ui/tabs'
import { StudioError, StudioSection } from '../StudioControls'
import type { WritingStudioModel } from '../WritingStudioModel/useWritingStudio/useWritingStudio'

type Profile = NonNullable<WritingStudioModel['profile']>

/** Imports a portable profile file of up to 2 MiB. */
function ProfileImport(props: { writingStudio: WritingStudioModel }) {
  const { busy, run, send, reload, setNotice } = props.writingStudio
  return (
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
  )
}

/** Edit, default, archive, export and delete for the selected profile. */
function ProfileActions(props: { writingStudio: WritingStudioModel; profile: Profile }) {
  const { profile } = props
  const {
    busy,
    open,
    change,
    exportProfile,
    setConfirmation,
    run,
    send,
    setSelected,
    reload,
  } = props.writingStudio
  return (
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
  )
}

/** Writing profiles: create, import and edit profiles and their versions. */
export function WritingProfilesTab(props: {
  writingStudio: WritingStudioModel
  projectId?: string
}) {
  const {
    newProfile,
    busy,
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
  } = props.writingStudio
  return (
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
        <ProfileImport writingStudio={props.writingStudio} />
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
                {JSON.stringify(profileDetail.data.version.config.instructions, null, 2)}
              </pre>
              <p className='text-xs text-muted-foreground'>
                Deriving a new version restores historical voice instructions and retains
                current preference assignments and writing examples.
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
          <ProfileActions writingStudio={props.writingStudio} profile={profile} />
        </div>
      )}
    </TabsContent>
  )
}
