import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { CheckIcon, LogInIcon } from 'lucide-react'

import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import { Skeleton } from '../../../../../components/ui/skeleton'
import { apiGet, apiPost } from '../../../../../utils/api/api/api'
import { useProviderScope } from '../../../lib/useProviderScope/useProviderScope'

export type ClaudeAccountChoice = 'machine' | 'project'

export type ClaudeAccountsResponse = {
  selected: ClaudeAccountChoice
  accounts: { account: ClaudeAccountChoice; signedIn: boolean; email: string | null }[]
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Where a Claude login lives, in words a user recognizes. */
export const claudeAccountSource = (
  account: ClaudeAccountChoice,
  owner = 'this project',
): string => (account === 'machine' ? 'Claude Code on this computer' : `Only ${owner}`)

/**
 * Connecting Claude starts with a sign-in choice: reuse a Claude Code login
 * that is already signed in, or sign in to a new account for this project.
 * `onChosen` runs only with a signed-in account.
 */
export function ClaudeAccountChooser(props: {
  onChosen: (account: ClaudeAccountChoice) => Promise<void>
}) {
  const { owner } = useProviderScope()
  const { data, error, mutate } = useSWR<ClaudeAccountsResponse>(
    '/api/claude-account',
    (path: string) => apiGet<ClaudeAccountsResponse>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const [busy, setBusy] = useState<ClaudeAccountChoice | null>(null)
  const [signingIn, setSigningIn] = useState(false)
  const [actionError, setActionError] = useState('')

  const use = async (account: ClaudeAccountChoice): Promise<void> => {
    setBusy(account)
    setActionError('')
    try {
      await props.onChosen(account)
    } catch (failure) {
      setActionError(messageOf(failure))
    } finally {
      setBusy(null)
    }
  }

  const signIn = async (): Promise<void> => {
    if (signingIn) return
    setActionError('')
    try {
      // A new sign-in is isolated to this project so it never changes the
      // machine's own Claude Code login.
      await apiPost({ path: '/api/claude-account/login', body: { account: 'project' } })
      setSigningIn(true)
    } catch (failure) {
      setActionError(messageOf(failure))
    }
  }

  const projectSignedIn = Boolean(
    data?.accounts.find((item) => item.account === 'project')?.signedIn,
  )
  useEffect(() => {
    if (!signingIn) return
    const refresh = (): void => {
      void apiGet<ClaudeAccountsResponse>({ path: '/api/claude-account?refresh=1' })
        .then((next) => mutate(next, false))
        .catch(() => undefined)
    }
    const interval = setInterval(refresh, 2000)
    const timeout = setTimeout(() => {
      setSigningIn(false)
      setActionError('Sign-in timed out. Try again.')
    }, 180_000)
    return () => {
      clearInterval(interval)
      clearTimeout(timeout)
    }
  }, [mutate, signingIn])
  useEffect(() => {
    if (!signingIn || !projectSignedIn) return
    setSigningIn(false)
    void use('project')
  }, [projectSignedIn, signingIn])

  if (error)
    return (
      <p role='alert' className='text-xs text-destructive'>
        {messageOf(error)}
      </p>
    )
  if (!data)
    return (
      <div
        className='flex flex-col gap-2'
        role='status'
        aria-label='Loading Claude sign-in'
      >
        <Skeleton className='h-12 w-full' />
        <Skeleton className='h-9 w-48' />
      </div>
    )

  const reusable = data.accounts.filter((item) => item.signedIn)
  const disabled = busy !== null || signingIn
  return (
    <div className='flex flex-col gap-3'>
      {reusable.length > 0 ? (
        <div className='flex flex-col gap-1.5'>
          <p className='text-xs font-medium text-muted-foreground'>
            Use a signed-in Claude account
          </p>
          {reusable.map((item) => (
            <Button
              key={item.account}
              type='button'
              variant='outline'
              className='h-auto justify-between py-2'
              disabled={disabled}
              onClick={() => void use(item.account)}
            >
              <span className='flex min-w-0 flex-col items-start text-left'>
                <span className='truncate'>{item.email ?? 'Claude account'}</span>
                <span className='truncate text-xs font-normal text-muted-foreground'>
                  {claudeAccountSource(item.account, owner)}
                </span>
              </span>
              {busy === item.account ? (
                <span className='text-xs text-muted-foreground'>Connecting…</span>
              ) : (
                <Badge variant='secondary'>
                  <CheckIcon data-icon='inline-start' />
                  Signed in
                </Badge>
              )}
            </Button>
          ))}
        </div>
      ) : (
        <p className='text-xs text-pretty text-muted-foreground'>
          No Claude account is signed in yet. Sign in to connect Claude.
        </p>
      )}
      <Button
        type='button'
        variant={reusable.length > 0 ? 'ghost' : 'default'}
        className='w-fit'
        disabled={disabled}
        onClick={() => void signIn()}
      >
        <LogInIcon data-icon='inline-start' />
        {signingIn ? 'Waiting for sign-in…' : 'Sign in with a new account'}
      </Button>
      {signingIn ? (
        <p className='text-xs text-muted-foreground'>
          Finish signing in in your browser. This updates automatically.
        </p>
      ) : null}
      {actionError ? (
        <p role='alert' className='text-xs text-destructive'>
          {actionError}
        </p>
      ) : null}
    </div>
  )
}
