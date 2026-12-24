import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { CheckIcon, LogInIcon } from 'lucide-react'

import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import { Skeleton } from '../../../../../components/ui/skeleton'
import { apiGet, apiPost } from '../../../../../utils/api/api/api'
import { useProviderScope } from '../../../lib/useProviderScope/useProviderScope'

type CodexAccount = {
  id: string
  name: string
  projectName: string | null
  owned: boolean
}
type AccountsResponse = {
  accounts: CodexAccount[]
  selectedId: string
  statuses: { id: string; signedIn: boolean }[]
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Where a Codex account comes from, in words a user recognizes. */
export const codexAccountSource = (
  account: {
    owned: boolean
    projectName: string | null
  },
  owner = 'this project',
): string =>
  account.owned
    ? `Only ${owner}`
    : account.projectName
      ? `Shared from ${account.projectName}`
      : 'Shared account'

/** Signed-in Codex accounts the project can reuse. */
function ReusableAccounts(props: {
  accounts: CodexAccount[]
  owner: string
  busy: boolean
  busyId: string | null
  onUse: (accountId: string) => void
}) {
  return (
    <div className='flex flex-col gap-1.5'>
      <p className='text-xs font-medium text-muted-foreground'>
        Use a signed-in Codex account
      </p>
      {props.accounts.map((account) => (
        <Button
          key={account.id}
          type='button'
          variant='outline'
          className='h-auto justify-between py-2'
          disabled={props.busy}
          onClick={() => props.onUse(account.id)}
        >
          <span className='flex min-w-0 flex-col items-start text-left'>
            <span className='truncate'>{account.name}</span>
            <span className='truncate text-xs font-normal text-muted-foreground'>
              {codexAccountSource(account, props.owner)}
            </span>
          </span>
          {props.busyId === account.id ? (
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
  )
}

/**
 * Connecting OpenAI starts with a Codex account choice: reuse an account that
 * is already signed in, or sign in to a new one. `onChosen` runs only once the
 * project has a signed-in account selected.
 */
export function CodexAccountChooser(props: { onChosen: () => Promise<void> }) {
  const { owner } = useProviderScope()
  const { data, error, mutate } = useSWR<AccountsResponse>(
    '/api/codex-accounts',
    (path: string) => apiGet<AccountsResponse>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const [busyId, setBusyId] = useState<string | null>(null)
  const [signingInId, setSigningInId] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')

  const signedIn = (id: string): boolean =>
    Boolean(data?.statuses.find((status) => status.id === id)?.signedIn)

  const use = async (accountId: string): Promise<void> => {
    setBusyId(accountId)
    setActionError('')
    try {
      await apiPost({ path: '/api/codex-accounts/select', body: { accountId } })
      await props.onChosen()
    } catch (failure) {
      setActionError(messageOf(failure))
    } finally {
      setBusyId(null)
    }
  }

  const signInNew = async (): Promise<void> => {
    if (!data || signingInId) return
    setActionError('')
    try {
      // The project's own account is the natural new sign-in. When it is
      // already signed in, create another isolated account for this project.
      const own = data.accounts.find((account) => account.owned)
      const account =
        own && !signedIn(own.id)
          ? own
          : (
              await apiPost<{ account: CodexAccount }>({
                path: '/api/codex-accounts',
                body: {
                  name: `${own?.name ?? 'Codex'} ${data.accounts.length + 1}`.slice(
                    0,
                    40,
                  ),
                },
              })
            ).account
      await apiPost({
        path: '/api/codex-accounts/login',
        body: { accountId: account.id },
      })
      setSigningInId(account.id)
      await mutate()
    } catch (failure) {
      setActionError(messageOf(failure))
    }
  }

  useEffect(() => {
    if (!signingInId) return
    const interval = setInterval(() => void mutate(), 2000)
    const timeout = setTimeout(() => {
      setSigningInId(null)
      setActionError('Sign-in timed out. Try again.')
    }, 180_000)
    return () => {
      clearInterval(interval)
      clearTimeout(timeout)
    }
  }, [mutate, signingInId])

  useEffect(() => {
    if (!signingInId || !signedIn(signingInId)) return
    const accountId = signingInId
    setSigningInId(null)
    void use(accountId)
  }, [data, signingInId])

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
        aria-label='Loading Codex accounts'
      >
        <Skeleton className='h-12 w-full' />
        <Skeleton className='h-9 w-48' />
      </div>
    )

  const reusable = data.accounts.filter((account) => signedIn(account.id))
  const busy = busyId !== null || signingInId !== null
  return (
    <div className='flex flex-col gap-3'>
      {reusable.length > 0 ? (
        <ReusableAccounts
          accounts={reusable}
          owner={owner}
          busy={busy}
          busyId={busyId}
          onUse={(accountId) => void use(accountId)}
        />
      ) : (
        <p className='text-xs text-pretty text-muted-foreground'>
          No Codex account is signed in yet. Sign in to connect OpenAI.
        </p>
      )}
      <Button
        type='button'
        variant={reusable.length > 0 ? 'ghost' : 'default'}
        className='w-fit'
        disabled={busy}
        onClick={() => void signInNew()}
      >
        <LogInIcon data-icon='inline-start' />
        {signingInId ? 'Waiting for sign-in…' : 'Sign in with a new account'}
      </Button>
      {signingInId ? (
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
