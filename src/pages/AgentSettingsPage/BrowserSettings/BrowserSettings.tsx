import { useEffect, useState, useSyncExternalStore } from 'react'
import { PlusIcon, Trash2Icon } from 'lucide-react'

import { Alert, AlertDescription } from '../../../components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../components/ui/alert-dialog'
import { Badge } from '../../../components/ui/badge'
import { Button } from '../../../components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog'
import { Field, FieldLabel } from '../../../components/ui/field'
import { Input } from '../../../components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select'
import {
  browserProfileLabel,
  createBrowserProfile,
  DEFAULT_BROWSER_PROFILE_ID,
  deleteBrowserProfile,
  getBrowserProfilesSnapshot,
  ISOLATED_BROWSER_PROFILE_ID,
  loadBrowserProfiles,
  selectBrowserProfile,
  subscribeBrowserProfiles,
  type BrowserProfileItem,
} from '@agent-center/modules/browser/lib/browserProfiles/browserProfiles'
import { desktopBridge } from '@agent-center/utils/host/host/host'

export function BrowserSettings() {
  const state = useSyncExternalStore(
    subscribeBrowserProfiles,
    getBrowserProfilesSnapshot,
    getBrowserProfilesSnapshot,
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [profileName, setProfileName] = useState('')
  const [createError, setCreateError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<BrowserProfileItem | null>(null)

  useEffect(() => {
    void loadBrowserProfiles()
  }, [])

  if (!desktopBridge()?.loadBrowserProfiles) {
    return (
      <Alert>
        <AlertDescription>
          Browser profiles are available in the Agent Center desktop app.
        </AlertDescription>
      </Alert>
    )
  }

  const { label } = browserProfileLabel({ state })

  const handleSelect = (profileId: string): void => {
    if (profileId === state.activeProfileId) return
    setSaving(true)
    setError('')
    void selectBrowserProfile({ profileId })
      .catch((failure: unknown) => {
        setError(failure instanceof Error ? failure.message : String(failure))
      })
      .finally(() => setSaving(false))
  }

  const handleCreate = async (): Promise<void> => {
    setSubmitting(true)
    setCreateError('')
    try {
      await createBrowserProfile({ name: profileName, select: true })
      setProfileName('')
      setCreateOpen(false)
    } catch (failure: unknown) {
      setCreateError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = (): void => {
    if (!deleteTarget) return
    const targetId = deleteTarget.id
    setDeleteTarget(null)
    setError('')
    void deleteBrowserProfile({ profileId: targetId }).catch((failure: unknown) => {
      setError(failure instanceof Error ? failure.message : String(failure))
    })
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Browser profile</CardTitle>
          <CardDescription className='text-pretty'>
            Use the shared Default profile so logins like Google carry across projects,
            switch to a custom named profile, or isolate this project&apos;s browser
            session.
          </CardDescription>
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          <Field data-invalid={Boolean(error)}>
            <FieldLabel>Profile used by this project</FieldLabel>
            <Select
              value={state.activeProfileId}
              disabled={saving}
              onValueChange={handleSelect}
            >
              <SelectTrigger className='w-full sm:w-96' aria-label='Browser profile'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value={DEFAULT_BROWSER_PROFILE_ID}>
                    Default (shared across projects)
                  </SelectItem>
                  <SelectItem value={ISOLATED_BROWSER_PROFILE_ID}>
                    Isolated (only this project)
                  </SelectItem>
                </SelectGroup>
                {state.profiles.length > 0 ? (
                  <SelectGroup>
                    <SelectLabel>Custom profiles</SelectLabel>
                    {state.profiles.map((profile) => (
                      <SelectItem key={profile.id} value={profile.id}>
                        {profile.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ) : null}
              </SelectContent>
            </Select>
            {error ? (
              <p role='alert' className='text-sm text-destructive'>
                {error}
              </p>
            ) : null}
          </Field>
          <Alert>
            <AlertDescription className='text-pretty'>
              {state.activeProfileId === DEFAULT_BROWSER_PROFILE_ID
                ? 'This project shares cookies and logins with every other project using the Default profile. Switching profiles reloads open browser tabs for this project.'
                : state.activeProfileId === ISOLATED_BROWSER_PROFILE_ID
                  ? 'This project uses its own isolated browser session. Cookies and logins stay separate from other projects.'
                  : `This project uses the "${label}" profile. Any other project set to "${label}" shares the same cookies and logins.`}
            </AlertDescription>
          </Alert>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Custom profiles</CardTitle>
          <CardDescription className='text-pretty'>
            Create named browser profiles (for example, Work or Personal) that any project
            can share.
          </CardDescription>
          <CardAction>
            <Button
              type='button'
              size='sm'
              onClick={() => {
                setProfileName('')
                setCreateError('')
                setCreateOpen(true)
              }}
            >
              <PlusIcon data-icon='inline-start' />
              New profile
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          {state.profiles.length === 0 ? (
            <p className='text-sm text-muted-foreground'>
              No custom profiles yet. Create one to keep separate accounts (like Work and
              Personal) across projects.
            </p>
          ) : (
            <div className='divide-y divide-border rounded-lg border border-border'>
              {state.profiles.map((profile) => {
                const active = state.activeProfileId === profile.id
                return (
                  <div
                    key={profile.id}
                    className='flex items-center justify-between gap-3 px-4 py-3'
                  >
                    <div className='flex min-w-0 items-center gap-2'>
                      <span className='truncate text-sm font-medium'>{profile.name}</span>
                      {active ? <Badge variant='secondary'>Active</Badge> : null}
                    </div>
                    <div className='flex shrink-0 items-center gap-2'>
                      {active ? null : (
                        <Button
                          type='button'
                          variant='outline'
                          size='sm'
                          disabled={saving}
                          onClick={() => handleSelect(profile.id)}
                        >
                          Use profile
                        </Button>
                      )}
                      <Button
                        type='button'
                        variant='ghost'
                        size='icon-sm'
                        aria-label={`Delete ${profile.name} profile`}
                        title={`Delete ${profile.name} profile`}
                        onClick={() => setDeleteTarget(profile)}
                      >
                        <Trash2Icon className='size-4 text-muted-foreground hover:text-destructive' />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New browser profile</DialogTitle>
            <DialogDescription>
              Create a named profile with its own cookies and logins. Any project can
              switch to it.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void handleCreate()
            }}
            className='grid gap-3'
          >
            <Input
              autoFocus
              aria-label='Profile name'
              placeholder='e.g. Work, Personal, Client A'
              maxLength={40}
              value={profileName}
              onChange={(event) => {
                setProfileName(event.target.value)
                if (createError) setCreateError('')
              }}
            />
            {createError ? (
              <p className='text-xs text-destructive'>{createError}</p>
            ) : null}
            <DialogFooter>
              <Button
                type='button'
                variant='outline'
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type='submit' disabled={submitting || !profileName.trim()}>
                Create &amp; switch
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete “{deleteTarget?.name}” browser profile?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Cookies and site data for this profile will be cleared, and any projects
              using it will switch back to Default.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>Delete profile</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
