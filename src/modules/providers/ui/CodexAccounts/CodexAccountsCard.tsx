import { useState } from 'react'
import useSWR from 'swr'

import { Button } from '@agent-center/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@agent-center/components/ui/dialog'
import { apiGet } from '@agent-center/utils/api/api/api'
import {
  CodexAccountChooser,
  codexAccountSource,
} from './CodexAccountChooser/CodexAccountChooser'
import { useProviderScope } from '../../lib/useProviderScope/useProviderScope'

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

/**
 * The Codex account the project's OpenAI models use: one status line and one
 * action. Choosing, sharing, or signing in to an account happens in the same
 * chooser that connects OpenAI.
 */
export function CodexAccountsCard(props: { onChanged?: () => void }) {
  const { owner } = useProviderScope()
  const { data, error, mutate } = useSWR<AccountsResponse>(
    '/api/codex-accounts',
    (path: string) => apiGet<AccountsResponse>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const [choosing, setChoosing] = useState(false)
  if (error)
    return (
      <p role='alert' className='text-sm text-destructive'>
        {error instanceof Error ? error.message : 'Codex accounts are unavailable.'}
      </p>
    )
  if (!data) return null
  const selected = data.accounts.find((account) => account.id === data.selectedId)
  const signedIn = Boolean(
    data.statuses.find((status) => status.id === data.selectedId)?.signedIn,
  )

  const chosen = async (): Promise<void> => {
    await mutate()
    setChoosing(false)
    props.onChanged?.()
  }

  return (
    <div className='flex flex-wrap items-center justify-between gap-3'>
      <div className='min-w-0'>
        {signedIn ? (
          <p className='truncate text-xs text-foreground/75'>
            Signed in
            {selected
              ? ` as ${selected.name} · ${codexAccountSource(selected, owner)}`
              : ''}
          </p>
        ) : (
          <p className='text-xs text-pretty text-warning'>
            Not signed in. OpenAI agents can’t run until you sign in.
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
              {signedIn ? 'Change OpenAI account' : 'Sign in to OpenAI'}
            </DialogTitle>
            <DialogDescription>
              Choose a signed-in Codex account or sign in to a new one for {owner}.
            </DialogDescription>
          </DialogHeader>
          {choosing ? <CodexAccountChooser onChosen={chosen} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
