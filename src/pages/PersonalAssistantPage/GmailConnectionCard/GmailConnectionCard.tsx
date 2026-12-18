import {
  CheckCircle2Icon,
  MailIcon,
  RotateCwIcon,
  TerminalIcon,
  UnlinkIcon,
  XIcon,
} from 'lucide-react'
import { useRef, useState } from 'react'
import useSWR from 'swr'

import { Badge } from '../../../components/ui/badge'
import { Button } from '../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card'
import { Input } from '../../../components/ui/input'

/**
 * Manages Personal Assistant's read-only Gmail connection: prefers an existing
 * local Gmail CLI (Antigravity Gmail plugin, gog, gws, or gmail CLI), with
 * Google Desktop OAuth (PKCE + macOS Keychain) available as an alternative.
 */
export function GmailConnectionCard() {
  const desktop = window.agentCenterDesktop
  const { data, mutate } = useSWR(
    desktop?.gmailStatus ? 'personalConnections:gmail' : null,
    () => desktop!.gmailStatus!(),
  )
  const [account, setAccount] = useState('')
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [showOAuth, setShowOAuth] = useState(false)
  const [busy, setBusy] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const attemptRef = useRef(0)

  const connectCli = async (props: {
    cli: 'antigravity' | 'gog' | 'gws' | 'gmail'
    binaryPath?: string
    label: string
  }): Promise<void> => {
    if (!desktop?.connectGmailCli) return
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await desktop.connectGmailCli({
        cli: props.cli,
        ...(props.binaryPath ? { binaryPath: props.binaryPath } : {}),
        ...(account.trim() ? { account: account.trim() } : {}),
      })
      setMessage(`Connected Gmail using ${props.label} (read-only).`)
      await mutate()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  const connectOAuth = async (): Promise<void> => {
    if (!desktop?.connectGmail || !clientId.trim()) return
    const attempt = ++attemptRef.current
    setBusy(true)
    setConnecting(true)
    setError(null)
    setMessage(null)
    try {
      const result = await desktop.connectGmail({
        clientId: clientId.trim(),
        ...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
      })
      if (attempt !== attemptRef.current) return
      if (!result.cancelled) {
        setClientSecret('')
        setMessage(`Connected ${result.email ?? 'Gmail'} (read-only).`)
        await mutate()
      }
    } catch (reason) {
      if (attempt !== attemptRef.current) return
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      if (attempt === attemptRef.current) {
        setBusy(false)
        setConnecting(false)
      }
    }
  }

  const cancelConnect = async (): Promise<void> => {
    attemptRef.current += 1
    await desktop?.cancelGmailConnect?.().catch(() => undefined)
    setBusy(false)
    setConnecting(false)
    setMessage('Sign-in cancelled. You can retry whenever you are ready.')
  }

  const test = async (): Promise<void> => {
    if (!desktop?.testGmail) return
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const result = await desktop.testGmail()
      setMessage(`Connection verified (${result.email}).`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  const disconnect = async (): Promise<void> => {
    if (!desktop?.disconnectGmail) return
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await desktop.disconnectGmail()
      setMessage('Gmail disconnected.')
      await mutate()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  const detectedClis = data?.detectedClis ?? []
  const connectedLabel =
    data?.mode === 'cli'
      ? `Local CLI (${data.cli})${data.account ? ` · ${data.account}` : ''}`
      : (data?.email ?? 'Gmail')

  return (
    <div className='mx-auto flex w-full max-w-3xl flex-col gap-6 p-6'>
      <div className='flex flex-col gap-1'>
        <h2 className='text-2xl font-semibold text-balance'>Connections</h2>
        <p className='text-sm text-pretty text-muted-foreground'>
          Services available exclusively to your Personal Assistant. Never shared with
          project coding agents.
        </p>
      </div>
      <Card>
        <CardHeader className='flex flex-row items-start justify-between gap-4'>
          <div className='flex items-start gap-3'>
            <span
              aria-hidden='true'
              className='flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted'
            >
              <MailIcon className='size-5' />
            </span>
            <div className='flex flex-col gap-1'>
              <div className='flex items-center gap-2'>
                <CardTitle>Gmail</CardTitle>
                <Badge variant={data?.connected ? 'default' : 'outline'}>
                  {data?.connected ? 'Connected' : 'Not connected'}
                </Badge>
                <Badge variant='secondary'>Read-only</Badge>
              </div>
              <CardDescription>
                Lets Personal Assistant search and read emails (for example, your Morning
                email brief job). Never sends, modifies, or deletes mail.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          {!desktop ? (
            <p className='text-sm text-muted-foreground'>
              Open Agent Center desktop app to connect Gmail.
            </p>
          ) : data?.connected ? (
            <div className='flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/40 p-3 ring-1 ring-foreground/10'>
              <div className='flex flex-col gap-0.5 text-sm'>
                <span className='font-medium'>{connectedLabel}</span>
                {data.connectedAt ? (
                  <span className='text-xs text-muted-foreground'>
                    Connected {new Date(data.connectedAt).toLocaleDateString()}
                  </span>
                ) : null}
              </div>
              <div className='flex items-center gap-2'>
                <Button
                  variant='outline'
                  size='sm'
                  onClick={() => void test()}
                  disabled={busy}
                >
                  <CheckCircle2Icon data-icon='inline-start' />
                  Test connection
                </Button>
                <Button
                  variant='ghost'
                  size='sm'
                  onClick={() => void disconnect()}
                  disabled={busy}
                >
                  <UnlinkIcon data-icon='inline-start' />
                  Disconnect
                </Button>
              </div>
            </div>
          ) : (
            <div className='flex flex-col gap-4'>
              <div className='flex flex-col gap-2'>
                <p className='text-xs font-medium text-muted-foreground'>
                  Local Gmail CLI
                </p>
                {detectedClis.length > 0 ? (
                  <div className='flex flex-col gap-2'>
                    {detectedClis.map((item) => (
                      <div
                        key={item.cli}
                        className='flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/40 p-3 ring-1 ring-foreground/10'
                      >
                        <div className='flex min-w-0 flex-col gap-0.5'>
                          <span className='inline-flex items-center gap-1.5 text-sm font-medium'>
                            <TerminalIcon className='size-3.5 shrink-0 text-muted-foreground' />
                            {item.label}
                          </span>
                          <span className='text-xs text-muted-foreground'>
                            {item.note}
                          </span>
                        </div>
                        <Button
                          size='sm'
                          disabled={busy}
                          onClick={() => void connectCli(item)}
                        >
                          Use {item.cli}
                        </Button>
                      </div>
                    ))}
                    <div className='flex flex-col gap-1.5 pt-1'>
                      <label htmlFor='gmail-cli-account' className='text-xs font-medium'>
                        Account email (optional, if multiple accounts are signed in)
                      </label>
                      <Input
                        id='gmail-cli-account'
                        placeholder='you@gmail.com'
                        value={account}
                        onChange={(event) => setAccount(event.target.value)}
                        disabled={busy}
                      />
                    </div>
                  </div>
                ) : (
                  <p className='text-xs text-muted-foreground'>
                    No local Gmail CLI detected yet. Install <code>gog</code>,{' '}
                    <code>gws</code>, or the Antigravity Gmail plugin, then refresh — or
                    use Google OAuth below.
                  </p>
                )}
              </div>

              <div className='border-t border-border pt-3'>
                <Button
                  variant='ghost'
                  size='sm'
                  className='px-0 text-xs text-muted-foreground'
                  onClick={() => setShowOAuth((open) => !open)}
                >
                  {showOAuth
                    ? 'Hide Google Desktop OAuth (Keychain)'
                    : 'Or connect with Google Desktop OAuth (Keychain)'}
                </Button>
                {showOAuth ? (
                  <div className='mt-3 flex flex-col gap-3'>
                    <div className='flex flex-col gap-1.5'>
                      <label htmlFor='gmail-client-id' className='text-xs font-medium'>
                        Google Desktop OAuth Client ID
                      </label>
                      <Input
                        id='gmail-client-id'
                        placeholder='1234567890-abc.apps.googleusercontent.com'
                        value={clientId}
                        onChange={(event) => setClientId(event.target.value)}
                        disabled={busy}
                      />
                    </div>
                    <div className='flex flex-col gap-1.5'>
                      <label
                        htmlFor='gmail-client-secret'
                        className='text-xs font-medium'
                      >
                        Client secret (if required by your Google Cloud Desktop OAuth
                        client)
                      </label>
                      <Input
                        id='gmail-client-secret'
                        type='password'
                        placeholder='Optional'
                        value={clientSecret}
                        onChange={(event) => setClientSecret(event.target.value)}
                        disabled={busy}
                      />
                    </div>
                    <div className='flex flex-wrap items-center gap-2'>
                      <Button
                        className='w-fit'
                        onClick={() => void connectOAuth()}
                        disabled={busy || !clientId.trim()}
                      >
                        <MailIcon data-icon='inline-start' />
                        {connecting ? 'Waiting for browser…' : 'Connect Gmail in browser'}
                      </Button>
                      {connecting ? (
                        <>
                          <Button
                            variant='outline'
                            size='sm'
                            onClick={() => void connectOAuth()}
                          >
                            <RotateCwIcon data-icon='inline-start' />
                            Retry
                          </Button>
                          <Button
                            variant='ghost'
                            size='sm'
                            onClick={() => void cancelConnect()}
                          >
                            <XIcon data-icon='inline-start' />
                            Cancel
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          )}
          {message ? <p className='text-sm text-muted-foreground'>{message}</p> : null}
          {error ? <p className='text-sm text-destructive'>{error}</p> : null}
        </CardContent>
      </Card>
    </div>
  )
}
