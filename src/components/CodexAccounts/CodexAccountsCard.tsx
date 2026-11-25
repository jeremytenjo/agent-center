import { useState } from 'react'
import useSWR from 'swr'

import { Button } from '../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { apiGet } from '../../utils/api'
import {
  CodexAccountChooser,
  codexAccountSource,
} from './CodexAccountChooser/CodexAccountChooser'
import { useProviderScope } from '../ProviderScope/ProviderScope'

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
    <div className='flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/20 p-3'>
      <div className='min-w-0'>
        <p className='text-sm font-medium'>OpenAI account</p>
        {signedIn ? (
          <p className='truncate text-xs text-muted-foreground'>
            Signed in
            {selected ? ` · ${selected.name} · ${codexAccountSource(selected, owner)}` : ''}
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
