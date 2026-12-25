import { useState } from 'react'
import { ExternalLinkIcon, Loader2Icon, TerminalIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { Input } from '../../../../components/ui/input'
import type { EmailCliKind } from '../../../../schemas/email.schema'
import { connectEmailCli, type DetectedEmailCli } from '../utils/emailApi/emailApi'
import { desktopBridge } from '../../../../utils/host/host/host'

/** Gmail CLIs already signed in on this Mac, each connectable as an account. */
function DetectedClis(props: {
  clis: DetectedEmailCli[]
  accountEmail: string
  busy: boolean
  onAccountEmail: (value: string) => void
  onConnect: (cli: EmailCliKind) => void
}) {
  return (
    <div className='flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-3'>
      <div className='flex items-center gap-2 text-xs font-medium text-muted-foreground'>
        <TerminalIcon className='size-3.5' />
        <span>Detected local Gmail CLIs</span>
      </div>
      <Input
        value={props.accountEmail}
        onChange={(event) => props.onAccountEmail(event.target.value)}
        placeholder='Email address or label (optional, e.g. you@gmail.com)'
        disabled={props.busy}
        aria-label='Account email or label'
      />
      <div className='flex flex-col gap-2'>
        {props.clis.map((item) => (
          <div
            key={item.cli}
            className='flex items-center justify-between gap-3 rounded-md border border-border bg-background px-3 py-2'
          >
            <div className='min-w-0'>
              <p className='text-sm font-medium'>{item.label}</p>
              <p className='truncate text-xs text-muted-foreground'>{item.note}</p>
            </div>
            <Button
              size='sm'
              disabled={props.busy}
              onClick={() => props.onConnect(item.cli)}
            >
              {props.busy ? <Loader2Icon className='size-3.5 animate-spin' /> : 'Connect'}
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Dialog to connect an email account via a local Gmail CLI or Google OAuth. */
export function ConnectEmailDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  detectedClis: DetectedEmailCli[]
  onConnected: (accountId?: string) => void
}) {
  const [accountEmail, setAccountEmail] = useState('')
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [showOAuth, setShowOAuth] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const desktop = desktopBridge()

  const connectCli = async (cli: EmailCliKind): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const { account } = await connectEmailCli({
        cli,
        ...(accountEmail.trim() ? { account: accountEmail.trim() } : {}),
      })
      setAccountEmail('')
      props.onConnected(account.id)
      props.onOpenChange(false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  const connectOAuth = async (): Promise<void> => {
    if (!desktop?.connectGmail || !clientId.trim()) return
    setBusy(true)
    setError(null)
    try {
      const result = await desktop.connectGmail({
        clientId: clientId.trim(),
        ...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
      })
      if (result.cancelled) return
      setClientId('')
      setClientSecret('')
      props.onConnected()
      props.onOpenChange(false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  const interactiveClis = props.detectedClis.filter(
    (item) => item.cli === 'gws' || item.cli === 'gog',
  )

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className='sm:max-w-lg'>
        <DialogHeader>
          <DialogTitle>Connect an email account</DialogTitle>
          <DialogDescription>
            Connect Gmail using a local CLI already signed in on this Mac or Google OAuth.
          </DialogDescription>
        </DialogHeader>
        <div className='flex flex-col gap-4'>
          {interactiveClis.length > 0 && (
            <DetectedClis
              clis={interactiveClis}
              accountEmail={accountEmail}
              busy={busy}
              onAccountEmail={setAccountEmail}
              onConnect={(cli) => void connectCli(cli)}
            />
          )}

          {desktop?.connectGmail && (
            <div className='flex flex-col gap-3'>
              <button
                type='button'
                onClick={() => setShowOAuth((open) => !open)}
                className='self-start text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground'
              >
                {showOAuth || interactiveClis.length === 0
                  ? 'Google OAuth (Desktop client)'
                  : 'Or connect with Google OAuth'}
              </button>
              {(showOAuth || interactiveClis.length === 0) && (
                <div className='flex flex-col gap-3 rounded-lg border border-border p-3'>
                  <Input
                    value={clientId}
                    onChange={(event) => setClientId(event.target.value)}
                    placeholder='Google OAuth Desktop Client ID'
                    disabled={busy}
                    aria-label='Google OAuth Client ID'
                  />
                  <Input
                    type='password'
                    value={clientSecret}
                    onChange={(event) => setClientSecret(event.target.value)}
                    placeholder='Client secret (optional)'
                    disabled={busy}
                    aria-label='Google OAuth Client Secret'
                  />
                  <DialogFooter>
                    <Button
                      disabled={busy || !clientId.trim()}
                      onClick={() => void connectOAuth()}
                    >
                      {busy ? (
                        <Loader2Icon className='size-3.5 animate-spin' />
                      ) : (
                        <ExternalLinkIcon data-icon='inline-start' />
                      )}
                      Sign in with Google
                    </Button>
                  </DialogFooter>
                </div>
              )}
            </div>
          )}

          {error && <ErrorMessage size='sm' message={error} />}
        </div>
      </DialogContent>
    </Dialog>
  )
}
