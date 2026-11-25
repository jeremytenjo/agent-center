import { useState } from 'react'
import useSWR from 'swr'

import { Button } from '../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog'
import { apiGet, apiPost } from '../../../utils/api'
import {
  ClaudeAccountChooser,
  claudeAccountSource,
  type ClaudeAccountChoice,
  type ClaudeAccountsResponse,
} from '../ClaudeAccountChooser/ClaudeAccountChooser'
import { useProviderScope } from '../../ProviderScope/ProviderScope'

/**
 * The Claude account a connected project uses: one status line and one action.
 * Choosing or signing in to an account happens in the same chooser that
 * connects Claude, so this card never signs in to a login behind your back.
 */
export function ClaudeAccountCard(props: { onChanged?: () => void }) {
  const { owner } = useProviderScope()
  const { data, mutate } = useSWR<ClaudeAccountsResponse>(
    '/api/claude-account',
    (path: string) => apiGet<ClaudeAccountsResponse>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const [choosing, setChoosing] = useState(false)
  if (!data) return null
  const selected = data.accounts.find((item) => item.account === data.selected)
  const signedIn = Boolean(selected?.signedIn)

  const choose = async (account: ClaudeAccountChoice): Promise<void> => {
    await apiPost({ path: '/api/agent-models/connect-claude', body: { account } })
    await mutate(
      await apiGet<ClaudeAccountsResponse>({ path: '/api/claude-account?refresh=1' }),
      false,
    )
    setChoosing(false)
    props.onChanged?.()
  }

  return (
    <div className='flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/20 p-3'>
      <div className='min-w-0'>
        <p className='text-sm font-medium'>Claude account</p>
        {signedIn ? (
          <p className='truncate text-xs text-muted-foreground'>
            Signed in{selected?.email ? ` as ${selected.email}` : ''} ·{' '}
            {claudeAccountSource(data.selected, owner)}
          </p>
        ) : (
          <p className='text-xs text-pretty text-warning'>
            Not signed in. Claude agents can’t run until you sign in.
          </p>
        )}
      </div>
      <Button
        type='button'
        size='sm'
        variant={signedIn ? 'outline' : 'default'}
        onClick={() => setChoosing(true)}
      >
        {signedIn ? 'Change account' : 'Sign in'}
      </Button>
      <Dialog open={choosing} onOpenChange={setChoosing}>
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>
              {signedIn ? 'Change Claude account' : 'Sign in to Claude'}
            </DialogTitle>
            <DialogDescription>
              Choose a signed-in Claude account or sign in to a new one for {owner}.
            </DialogDescription>
          </DialogHeader>
          {choosing ? <ClaudeAccountChooser onChosen={choose} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
