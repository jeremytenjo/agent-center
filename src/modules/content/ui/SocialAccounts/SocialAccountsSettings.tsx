import { useState } from 'react'
import useSWR from 'swr'
import { ExternalLinkIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../components/ui/card'
import { Field, FieldLabel } from '../../../../components/ui/field'
import { Input } from '../../../../components/ui/input'
import { Skeleton } from '../../../../components/ui/skeleton'
import { StudioError } from '../ContentStudio/StudioControls'
import {
  confirmPublishing,
  publishingApi,
  type PublishingCatalog,
} from '../ContentStudio/Publishing/publishingApi'

type SocialPlatform = {
  id: string
  label: string
  destination: string
  handlePlaceholder: string
  urlPlaceholder: string
}

/**
 * Social platforms Content Studio can post to. Every platform supports adding
 * a browser / computer-use account by username so an agent can verify the
 * signed-in browser session before posting.
 */
const SOCIAL_PLATFORMS: SocialPlatform[] = [
  {
    id: 'twitter',
    label: 'Twitter (X)',
    destination: 'x',
    handlePlaceholder: '@username',
    urlPlaceholder: 'https://x.com/username',
  },
  {
    id: 'youtube',
    label: 'YouTube',
    destination: 'youtube',
    handlePlaceholder: '@channel',
    urlPlaceholder: 'https://youtube.com/@channel',
  },
  {
    id: 'instagram',
    label: 'Instagram',
    destination: 'instagram',
    handlePlaceholder: '@username',
    urlPlaceholder: 'https://instagram.com/username',
  },
  {
    id: 'facebook',
    label: 'Facebook',
    destination: 'facebook',
    handlePlaceholder: 'username or page',
    urlPlaceholder: 'https://facebook.com/page',
  },
  {
    id: 'devto',
    label: 'Dev.to',
    destination: 'dev-to',
    handlePlaceholder: '@username',
    urlPlaceholder: 'https://dev.to/username',
  },
]

/**
 * Social accounts every project's Content Studio can publish through. Supports
 * adding accounts by username for computer-use posting, alongside any
 * API-connected accounts.
 */
export function SocialAccountsSettings() {
  const catalog = useSWR<PublishingCatalog>(['publishing-accounts', 'all'], () =>
    publishingApi({ body: { operation: 'catalog', all: true } }),
  )
  const [addingFor, setAddingFor] = useState<string | null>(null)
  const [username, setUsername] = useState('')
  const [profileUrl, setProfileUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<unknown>()

  // Personal accounts are listed by every project, so one account can repeat.
  const accounts = [
    ...new Map((catalog.data?.accounts ?? []).map((item) => [item.id, item])).values(),
  ].filter((item) => item.connected)

  const openAdd = (destination: string) => {
    setAddingFor(destination)
    setUsername('')
    setProfileUrl('')
    setActionError(undefined)
  }

  const saveAccount = async (destination: string) => {
    if (busy || !username.trim()) return
    setBusy(true)
    setActionError(undefined)
    try {
      const trimmedUrl = profileUrl.trim()
      const { result } = await confirmPublishing({
        request: {
          operation: 'connect-browser',
          destination,
          username: username.trim(),
          ...(trimmedUrl ? { profileUrl: trimmedUrl } : {}),
          ownership: 'personal',
        },
      })
      if (!result.cancelled) {
        setAddingFor(null)
        setUsername('')
        setProfileUrl('')
        await catalog.mutate()
      }
    } catch (failure) {
      setActionError(failure)
    } finally {
      setBusy(false)
    }
  }

  const removeAccount = async (accountId: string) => {
    if (busy) return
    setBusy(true)
    setActionError(undefined)
    try {
      const { result } = await confirmPublishing({
        request: { operation: 'disconnect', accountId },
      })
      if (!result.cancelled) await catalog.mutate()
    } catch (failure) {
      setActionError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className='flex flex-col gap-4'>
      <StudioError error={actionError ?? catalog.error} />
      {!catalog.data && !catalog.error
        ? SOCIAL_PLATFORMS.map((platform) => (
            <Card key={platform.id} size='sm'>
              <CardHeader>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <div className='flex items-center gap-2'>
                    <Skeleton className='h-4 w-24' />
                    <Skeleton className='h-5 w-24 rounded-full' />
                  </div>
                  <Skeleton className='h-7 w-24 rounded-md' />
                </div>
                <Skeleton className='h-3.5 w-3/4 max-w-md' />
              </CardHeader>
              <CardContent>
                <Skeleton className='h-4 w-40' />
              </CardContent>
            </Card>
          ))
        : SOCIAL_PLATFORMS.map((platform) => {
            const connected = accounts.filter(
              (item) => item.destination === platform.destination,
            )
            const isAdding = addingFor === platform.destination
            return (
              <Card key={platform.id} size='sm'>
                <CardHeader>
                  <div className='flex flex-wrap items-center justify-between gap-2'>
                    <CardTitle className='flex items-center gap-2'>
                      {platform.label}
                      <Badge variant='secondary'>Computer use</Badge>
                    </CardTitle>
                    {!isAdding && (
                      <Button
                        type='button'
                        variant='outline'
                        size='xs'
                        disabled={busy}
                        onClick={() => openAdd(platform.destination)}
                      >
                        <PlusIcon data-icon='inline-start' />
                        Add account
                      </Button>
                    )}
                  </div>
                  <CardDescription className='text-pretty'>
                    Add your username so agents can verify the signed-in browser account
                    before posting.
                  </CardDescription>
                </CardHeader>
                <CardContent className='flex flex-col gap-3 text-sm'>
                  {connected.length > 0 ? (
                    <ul className='flex flex-col divide-y'>
                      {connected.map((item) => {
                        const handle = item.username
                          ? '@' + item.username
                          : item.displayName
                        const showDisplayName =
                          item.displayName && item.displayName !== handle
                        return (
                          <li
                            key={item.id}
                            className='flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0'
                          >
                            <div className='flex min-w-0 flex-wrap items-center gap-2'>
                              <span className='font-medium'>{handle}</span>
                              {showDisplayName && (
                                <span className='text-muted-foreground'>
                                  {item.displayName}
                                </span>
                              )}
                              <Badge variant='outline'>
                                {item.mode === 'browser' ? 'Computer use' : 'API'}
                              </Badge>
                              {item.profileUrl && (
                                <a
                                  href={item.profileUrl}
                                  target='_blank'
                                  rel='noreferrer'
                                  className='inline-flex items-center gap-1 text-xs text-muted-foreground underline hover:text-foreground'
                                >
                                  Profile
                                  <ExternalLinkIcon
                                    aria-hidden='true'
                                    className='size-3'
                                  />
                                </a>
                              )}
                            </div>
                            <Button
                              type='button'
                              variant='ghost'
                              size='xs'
                              disabled={busy}
                              aria-label={`Remove ${handle} from ${platform.label}`}
                              onClick={() => void removeAccount(item.id)}
                            >
                              <Trash2Icon data-icon='inline-start' />
                              Remove
                            </Button>
                          </li>
                        )
                      })}
                    </ul>
                  ) : (
                    !isAdding && (
                      <p className='text-muted-foreground'>No accounts added.</p>
                    )
                  )}
                  {isAdding && (
                    <form
                      className='flex flex-col gap-3 rounded-lg border bg-muted/40 p-3'
                      onSubmit={(event) => {
                        event.preventDefault()
                        void saveAccount(platform.destination)
                      }}
                    >
                      <div className='grid gap-3 sm:grid-cols-2'>
                        <Field>
                          <FieldLabel htmlFor={`social-username-${platform.id}`}>
                            Username / handle
                          </FieldLabel>
                          <Input
                            id={`social-username-${platform.id}`}
                            autoFocus
                            value={username}
                            placeholder={platform.handlePlaceholder}
                            disabled={busy}
                            onChange={(event) => setUsername(event.target.value)}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`social-url-${platform.id}`}>
                            Profile URL (optional)
                          </FieldLabel>
                          <Input
                            id={`social-url-${platform.id}`}
                            type='url'
                            value={profileUrl}
                            placeholder={platform.urlPlaceholder}
                            disabled={busy}
                            onChange={(event) => setProfileUrl(event.target.value)}
                          />
                        </Field>
                      </div>
                      <div className='flex items-center gap-2'>
                        <Button
                          type='submit'
                          size='sm'
                          disabled={busy || !username.trim()}
                        >
                          {busy ? 'Saving…' : 'Add account'}
                        </Button>
                        <Button
                          type='button'
                          size='sm'
                          variant='ghost'
                          disabled={busy}
                          onClick={() => {
                            setAddingFor(null)
                            setActionError(undefined)
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  )}
                </CardContent>
              </Card>
            )
          })}
    </div>
  )
}
