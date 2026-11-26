import { useEffect, useState } from 'react'

import { Alert, AlertDescription } from '../ui/alert'
import { Button } from '../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { Field, FieldDescription, FieldLabel } from '../ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'

type SignInBrowser = { id: string; name: string }

/**
 * Signs in to a website in a system browser and copies its cookies into the
 * in-app browser. Google and other providers refuse sign-in inside embedded
 * browsers, so the OAuth step has to happen in a real one.
 */
export function SystemSignInDialog(props: {
  previewId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const bridge = window.agentCenterDesktop
  const [browsers, setBrowsers] = useState<SignInBrowser[] | null>(null)
  const [browserId, setBrowserId] = useState('')
  const [busy, setBusy] = useState(false)
  const [opened, setOpened] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!props.open) return
    setOpened(false)
    setError('')
    let active = true
    void Promise.resolve(bridge?.listSignInBrowsers?.())
      .then((response) => {
        if (!active) return
        const list = response?.browsers ?? []
        setBrowsers(list)
        setBrowserId((current) =>
          list.some((browser) => browser.id === current) ? current : (list[0]?.id ?? ''),
        )
      })
      .catch((failure: unknown) => {
        if (!active) return
        setBrowsers([])
        setError(failure instanceof Error ? failure.message : String(failure))
      })
    return () => {
      active = false
    }
  }, [bridge, props.open])

  const browserName = browsers?.find((browser) => browser.id === browserId)?.name ?? ''

  const run = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const openInBrowser = () =>
    run(async () => {
      await bridge?.openPreviewInBrowser?.(props.previewId, browserId)
      setOpened(true)
    })

  const importSignIn = () =>
    run(async () => {
      const response = await bridge?.importPreviewBrowserCookies?.(
        props.previewId,
        browserId,
      )
      if (!response) return
      if (response.imported === 0) {
        setError(
          `${browserName} has no cookies for ${response.domain} yet. It can take up to 30 seconds after signing in for the browser to save them.`,
        )
        return
      }
      props.onOpenChange(false)
    })

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sign in with a system browser</DialogTitle>
          <DialogDescription className='text-pretty'>
            Google and some other sign-in providers block embedded browsers. Sign in to
            this website in a browser on your Mac, then import its cookies here.
          </DialogDescription>
        </DialogHeader>

        {browsers === null ? null : browsers.length === 0 ? (
          <Alert>
            <AlertDescription>
              No supported browser was found. Install Google Chrome, Arc, Brave,
              Microsoft Edge, or Chromium on this Mac.
            </AlertDescription>
          </Alert>
        ) : (
          <Field>
            <FieldLabel htmlFor='system-sign-in-browser'>Browser</FieldLabel>
            <Select value={browserId} onValueChange={setBrowserId} disabled={busy}>
              <SelectTrigger id='system-sign-in-browser' className='w-full'>
                <SelectValue placeholder='Choose a browser' />
              </SelectTrigger>
              <SelectContent>
                {browsers.map((browser) => (
                  <SelectItem key={browser.id} value={browser.id}>
                    {browser.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription className='text-pretty'>
              Importing reads only this website's cookies. macOS asks once for access to
              the browser's Safe Storage key.
            </FieldDescription>
          </Field>
        )}

        {error ? (
          <p role='alert' className='text-sm text-destructive text-pretty'>
            {error}
          </p>
        ) : null}

        <DialogFooter>
          <Button
            type='button'
            variant={opened ? 'outline' : 'default'}
            disabled={busy || !browserId}
            onClick={() => void openInBrowser()}
          >
            {browserName ? `Open in ${browserName}` : 'Open in browser'}
          </Button>
          <Button
            type='button'
            variant={opened ? 'default' : 'outline'}
            disabled={busy || !browserId}
            onClick={() => void importSignIn()}
          >
            Import sign-in
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
