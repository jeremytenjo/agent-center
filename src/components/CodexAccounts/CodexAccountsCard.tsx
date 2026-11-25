import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { PlusIcon } from 'lucide-react'

import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Card, CardContent } from '../ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { Field, FieldLabel } from '../ui/field'
import { Input } from '../ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import { apiGet, apiPost } from '../../utils/api'

type CodexAccount = {
  id: string
  name: string
  home: string
  projectPath: string | null
  projectName: string | null
  owned: boolean
}
type CodexAccountStatus = { id: string; signedIn: boolean; detail: string }
type AccountsResponse = {
  accounts: CodexAccount[]
  selectedId: string
  statuses: CodexAccountStatus[]
}

/** The project's own account reads as its name; shared ones name their project. */
const accountLabel = (account: CodexAccount): string => {
  if (account.owned) return account.name
  return account.projectName && account.projectName !== account.name
    ? `${account.projectName} · ${account.name}`
    : account.name
}

export function CodexAccountsCard(props: {
  onChanged?: () => void
  /** Render as a section inside a provider card instead of its own card. */
  embedded?: boolean
}) {
  const { data, error, isLoading, mutate } = useSWR<AccountsResponse>(
    '/api/codex-accounts',
    (path: string) => apiGet<AccountsResponse>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const selected = data?.accounts.find((account) => account.id === data.selectedId)
  const status = data?.statuses.find((item) => item.id === data?.selectedId)

  const select = async (accountId: string): Promise<void> => {
    setBusy(true)
    setActionError('')
    try {
      await apiPost({
        path: '/api/codex-accounts/select',
        body: { accountId },
      })
      setSigningIn(false)
      await mutate()
      props.onChanged?.()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const create = async (): Promise<void> => {
    if (creating || !name.trim()) return
    setCreating(true)
    setActionError('')
    try {
      const result = await apiPost<{ account: CodexAccount }>({
        path: '/api/codex-accounts',
        body: { name: name.trim() },
      })
      setCreateOpen(false)
      setName('')
      await select(result.account.id)
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setCreating(false)
    }
  }

  const signIn = async (): Promise<void> => {
    if (!selected || signingIn || busy) return
    setActionError('')
    setSigningIn(true)
    try {
      await apiPost({
        path: '/api/codex-accounts/login',
        body: { accountId: selected.id },
      })
    } catch (failure) {
      setSigningIn(false)
      setActionError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  useEffect(() => {
    if (!signingIn) return
    const interval = setInterval(() => void mutate(), 2000)
    const timeout = setTimeout(() => setSigningIn(false), 120_000)
    return () => {
      clearInterval(interval)
      clearTimeout(timeout)
    }
  }, [mutate, signingIn])
  useEffect(() => {
    if (status?.signedIn) setSigningIn(false)
  }, [status?.signedIn])
  // A finished sign-in only updates this card's own status. Tell the parent
  // when the selected account flips to signed in so its model data and
  // provider model list stop saying "Sign-in required" without a manual
  // refresh. This also covers a sign-in completed outside the in-app flow
  // once a focus revalidation reports it.
  const wasSignedIn = useRef<boolean | undefined>(undefined)
  useEffect(() => {
    if (!status) return
    if (wasSignedIn.current === false && status.signedIn) props.onChanged?.()
    wasSignedIn.current = status.signedIn
  }, [props.onChanged, status])

  if (isLoading) return null
  if (error || !data)
    return (
      <p role='alert' className='text-sm text-destructive'>
        {error instanceof Error ? error.message : 'Codex accounts are unavailable.'}
      </p>
    )

  const body = (
    <>
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='min-w-0'>
          <p className='text-sm font-medium'>Codex accounts</p>
          <p className='text-xs text-pretty text-muted-foreground'>
            Each project gets its own Codex sign-in. Select another project's account to
            share it with this project.
          </p>
        </div>
        <Button
          type='button'
          variant='outline'
          size='sm'
          onClick={() => setCreateOpen(true)}
        >
          <PlusIcon data-icon='inline-start' />
          New account
        </Button>
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        <Select
          value={data.selectedId}
          disabled={busy}
          onValueChange={(value) => void select(value)}
        >
          <SelectTrigger className='w-56' aria-label='Codex account'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {data.accounts.map((account) => (
              <SelectItem key={account.id} value={account.id}>
                {accountLabel(account)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {status ? (
          <Badge variant={status.signedIn ? 'secondary' : 'outline'}>
            {status.signedIn ? 'Signed in' : 'Sign-in required'}
          </Badge>
        ) : null}
        {status && !status.signedIn ? (
          <Button
            type='button'
            size='sm'
            disabled={busy || signingIn}
            onClick={() => void signIn()}
          >
            {signingIn ? 'Waiting for sign-in…' : 'Sign in'}
          </Button>
        ) : null}
        <Button
          type='button'
          variant='ghost'
          size='sm'
          onClick={() => {
            void mutate()
              .then(() => props.onChanged?.())
              .catch(() => undefined)
          }}
        >
          Refresh
        </Button>
      </div>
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
    </>
  )

  const dialog = (
    <Dialog open={createOpen} onOpenChange={setCreateOpen}>
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>New Codex account</DialogTitle>
          <DialogDescription>
            Creates an isolated Codex home for this project. Other projects can use it
            only when you select it there.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor='codex-account-name'>Account name</FieldLabel>
          <Input
            id='codex-account-name'
            value={name}
            autoFocus
            maxLength={40}
            placeholder='Work account'
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void create()
              }
            }}
          />
        </Field>
        <DialogFooter>
          <Button type='button' variant='ghost' onClick={() => setCreateOpen(false)}>
            Cancel
          </Button>
          <Button
            type='button'
            disabled={creating || !name.trim()}
            onClick={() => void create()}
          >
            {creating ? 'Creating…' : 'Create account'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  return (
    <>
      {props.embedded ? (
        <div className='flex flex-col gap-3 rounded-lg border border-border/60 bg-muted/20 p-3'>
          {body}
        </div>
      ) : (
        <Card>
          <CardContent className='flex flex-col gap-3 p-4'>{body}</CardContent>
        </Card>
      )}
      {dialog}
    </>
  )
}
