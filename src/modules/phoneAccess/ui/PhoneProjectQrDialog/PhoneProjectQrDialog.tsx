import { useEffect, useMemo, useState } from 'react'
import { CheckIcon, CopyIcon, SettingsIcon, SmartphoneIcon } from 'lucide-react'
import { renderSVG } from 'uqr'

import { Button } from '../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { Skeleton } from '../../../../components/ui/skeleton'
import {
  phoneAccessStatusSchema,
  type PhoneAccessStatus,
} from '../../core/phoneAccessSettings/phoneAccessSettings'
import { phonePageUrl } from '../../core/phoneUrls/phoneUrls'
import { desktopBridge } from '../../../../utils/host/host/host'

const messageOf = (reason: unknown): string =>
  reason instanceof Error
    ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(reason)

/**
 * Computes the same 16-character SHA-256 project id as `phoneProjectId` on the
 * server, using Web Crypto so the renderer can build deep links to a project.
 */
export async function phoneProjectUrl(props: {
  baseUrl: string
  directory: string
}): Promise<{ projectId: string; url: string }> {
  const bytes = new TextEncoder().encode(props.directory)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const projectId = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  )
    .join('')
    .slice(0, 16)
  const base = props.baseUrl.replace(/\/+$/, '')
  return {
    projectId,
    url: `${base}${phonePageUrl({ kind: 'project', projectId })}`,
  }
}

/**
 * Reads phone access status each time the dialog opens and, when phone access
 * is ready, builds the project's phone link and its QR code.
 */
function usePhoneProjectLink(props: { open: boolean; projectPath?: string }) {
  const bridge = desktopBridge()
  const [status, setStatus] = useState<PhoneAccessStatus | null>(null)
  const [projectUrl, setProjectUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!props.open) return
    let cancelled = false
    setLoading(true)
    setError(null)
    setProjectUrl(null)
    setCopied(false)
    void (async () => {
      try {
        const next = phoneAccessStatusSchema.parse(await bridge?.phoneAccessStatus?.())
        if (cancelled) return
        setStatus(next)
        const baseUrl =
          next.tailscale.state === 'running' ? next.tailscale.url : undefined
        if (next.settings.enabled && next.listening && baseUrl && props.projectPath) {
          const { url } = await phoneProjectUrl({
            baseUrl,
            directory: props.projectPath,
          })
          if (!cancelled) setProjectUrl(url)
        }
      } catch (reason) {
        if (!cancelled) setError(messageOf(reason))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [bridge, props.open, props.projectPath])

  const qr = useMemo(
    () =>
      projectUrl
        ? `data:image/svg+xml;utf8,${encodeURIComponent(
            renderSVG(projectUrl, {
              border: 2,
              whiteColor: '#ffffff',
              blackColor: '#000000',
            }),
          )}`
        : null,
    [projectUrl],
  )

  const copyLink = () => {
    if (!projectUrl) return
    void navigator.clipboard.writeText(projectUrl).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    })
  }

  return { status, projectUrl, loading, error, copied, qr, copyLink }
}

/**
 * Shows a QR code that opens the current project directly in the phone PWA.
 * When phone access is off or Tailscale is unavailable, guides the person to
 * Phone Access settings.
 */
export function PhoneProjectQrDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectName?: string
  projectPath?: string
  onOpenSettings: () => void
}) {
  const { status, projectUrl, loading, error, copied, qr, copyLink } =
    usePhoneProjectLink({
      open: props.open,
      projectPath: props.projectPath,
    })

  const openSettings = () => {
    props.onOpenChange(false)
    props.onOpenSettings()
  }

  const enabled = Boolean(status?.settings.enabled)
  const ready =
    enabled &&
    Boolean(status?.listening) &&
    status?.tailscale.state === 'running' &&
    Boolean(projectUrl)
  const label = props.projectName || 'this project'

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className='sm:max-w-sm'>
        <DialogHeader>
          <DialogTitle className='flex items-center gap-2'>
            <SmartphoneIcon aria-hidden='true' className='size-4 text-muted-foreground' />
            Open on Phone
          </DialogTitle>
          <DialogDescription className='text-pretty'>
            Scan with your phone’s camera to open {label} in the Agent Center phone app.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className='flex flex-col items-center gap-3 py-1'>
            <Skeleton className='size-48 rounded-lg' />
            <Skeleton className='h-9 w-full rounded-lg' />
            <Skeleton className='h-3 w-56' />
          </div>
        ) : error ? (
          <p role='alert' className='text-sm text-pretty text-destructive'>
            {error}
          </p>
        ) : ready && qr && projectUrl ? (
          <div className='flex flex-col items-center gap-3 py-1'>
            <img
              src={qr}
              alt={`QR code to open ${label} on your phone`}
              className='size-48 rounded-lg bg-white'
            />
            <div className='flex w-full items-center gap-2 rounded-lg border bg-muted/40 px-2.5 py-1.5'>
              <code className='min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground'>
                {projectUrl}
              </code>
              <Button
                type='button'
                variant='ghost'
                size='icon-xs'
                aria-label='Copy phone link'
                title='Copy phone link'
                onClick={copyLink}
              >
                {copied ? (
                  <CheckIcon className='size-3.5' />
                ) : (
                  <CopyIcon className='size-3.5' />
                )}
              </Button>
            </div>
            {status && status.devices.length === 0 ? (
              <p className='text-center text-xs text-pretty text-muted-foreground'>
                No phone is paired yet. Pair your phone in Phone Access settings first.
              </p>
            ) : (
              <p className='text-center text-xs text-pretty text-muted-foreground'>
                Requires Tailscale on the same tailnet and a paired phone.
              </p>
            )}
          </div>
        ) : (
          <div className='flex flex-col gap-2 py-1 text-sm text-pretty text-muted-foreground'>
            {!enabled ? (
              <p>
                Phone access is turned off. Turn it on in Settings → Phone Access to open
                projects on your phone.
              </p>
            ) : status?.error ? (
              <p role='alert' className='text-destructive'>
                {status.error}
              </p>
            ) : status?.tailscale.state !== 'running' ? (
              <p className='text-warning'>{status?.tailscale.message}</p>
            ) : (
              <p>Phone access is not ready yet. Check Phone Access settings.</p>
            )}
          </div>
        )}
        <DialogFooter>
          <Button type='button' variant='outline' size='sm' onClick={openSettings}>
            <SettingsIcon data-icon='inline-start' />
            Phone Access settings
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
