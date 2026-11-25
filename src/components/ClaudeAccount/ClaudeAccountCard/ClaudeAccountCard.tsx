import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'

import { Badge } from '../../ui/badge'
import { Button } from '../../ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../ui/select'
import { apiGet, apiPost } from '../../../utils/api'
import {
  claudeAccountLabel,
  type ClaudeAccountChoice,
  type ClaudeAccountsResponse,
} from '../ClaudeAccountChooser/ClaudeAccountChooser'

/** The Claude sign-in a connected project uses, shown in its provider card. */
export function ClaudeAccountCard(props: { onChanged?: () => void }) {
  const { data, mutate } = useSWR<ClaudeAccountsResponse>(
    '/api/claude-account',
    (path: string) => apiGet<ClaudeAccountsResponse>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const [busy, setBusy] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [actionError, setActionError] = useState('')
  const selected = data?.accounts.find((item) => item.account === data.selected)

  const refresh = async (): Promise<void> => {
    const next = await apiGet<ClaudeAccountsResponse>({
      path: '/api/claude-account?refresh=1',
    })
    await mutate(next, false)
  }

  const select = async (account: ClaudeAccountChoice): Promise<void> => {
    setBusy(true)
    setActionError('')
    try {
      await apiPost({ path: '/api/agent-models/connect-claude', body: { account } })
      await refresh()
      props.onChanged?.()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const signIn = async (): Promise<void> => {
    if (!data || signingIn) return
    setActionError('')
    try {
      await apiPost({
        path: '/api/claude-account/login',
        body: { account: data.selected },
      })
      setSigningIn(true)
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  useEffect(() => {
    if (!signingIn) return
    const interval = setInterval(() => void refresh().catch(() => undefined), 2000)
    const timeout = setTimeout(() => setSigningIn(false), 180_000)
    return () => {
      clearInterval(interval)
      clearTimeout(timeout)
    }
  }, [signingIn])
  // Tell the parent when the selected sign-in flips to signed in so model
  // readiness updates without a manual reload.
  const wasSignedIn = useRef<boolean | undefined>(undefined)
  useEffect(() => {
    if (!selected) return
    if (selected.signedIn) setSigningIn(false)
    if (wasSignedIn.current === false && selected.signedIn) props.onChanged?.()
    wasSignedIn.current = selected.signedIn
  }, [props.onChanged, selected])

  if (!data) return null
  return (
    <div className='flex flex-col gap-3 rounded-lg border border-border/60 bg-muted/20 p-3'>
      <div className='min-w-0'>
        <p className='text-sm font-medium'>Claude sign-in</p>
        <p className='text-xs text-pretty text-muted-foreground'>
          Use your Claude Code sign-in, or a sign-in that belongs only to this project.
        </p>
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        <Select
          value={data.selected}
          disabled={busy}
          onValueChange={(value) => void select(value as ClaudeAccountChoice)}
        >
          <SelectTrigger className='w-72' aria-label='Claude sign-in'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {data.accounts.map((item) => (
              <SelectItem
                key={item.account}
                value={item.account}
                disabled={!item.signedIn && item.account !== data.selected}
              >
                {claudeAccountLabel(item)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {selected ? (
          <Badge variant={selected.signedIn ? 'secondary' : 'outline'}>
            {selected.signedIn ? 'Signed in' : 'Sign-in required'}
          </Badge>
        ) : null}
        {selected && !selected.signedIn ? (
          <Button
            type='button'
            size='sm'
            disabled={busy || signingIn}
            onClick={() => void signIn()}
          >
            {signingIn ? 'Waiting for sign-in…' : 'Sign in'}
          </Button>
        ) : null}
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
    </div>
  )
}
