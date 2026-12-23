import { useEffect, useState } from 'react'

import { Skeleton } from '../../../../../components/ui/skeleton'

// No scripts, no network: only inline styles and embedded images render.
const framePolicy =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob:; style-src \'unsafe-inline\'; font-src data:">'

const docxStyles = `<style>
  body { margin: 0; padding: 20px; font: 16px/1.55 -apple-system, system-ui, sans-serif; color: #111; background: #fff; word-wrap: break-word; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; max-width: 100%; }
  td, th { border: 1px solid #ccc; padding: 4px 8px; vertical-align: top; }
</style>`

/**
 * An HTML file or a Word document, shown in a sandboxed frame with an opaque
 * origin, so the attachment can neither run code nor reach this app.
 */
export function DocumentFramePreview(props: { file: File; kind: 'html' | 'docx' }) {
  const [srcDoc, setSrcDoc] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setSrcDoc(null)
    setError(null)
    void (async () => {
      try {
        if (props.kind === 'html') {
          const html = await props.file.text()
          if (!cancelled)
            setSrcDoc(
              `<!doctype html><meta charset="utf-8">${framePolicy}<meta name="viewport" content="width=device-width, initial-scale=1">${html}`,
            )
          return
        }
        const mammoth = await import('mammoth')
        const { value } = await mammoth.convertToHtml({
          arrayBuffer: await props.file.arrayBuffer(),
        })
        if (!cancelled)
          setSrcDoc(
            `<!doctype html><meta charset="utf-8">${framePolicy}<meta name="viewport" content="width=device-width, initial-scale=1">${docxStyles}${value}`,
          )
      } catch (reason) {
        if (!cancelled)
          setError(
            reason instanceof Error ? reason.message : 'Could not open this document.',
          )
      }
    })()
    return () => {
      cancelled = true
    }
  }, [props.file, props.kind])

  if (error)
    return (
      <p className='p-8 text-center text-sm text-pretty text-muted-foreground'>{error}</p>
    )
  if (srcDoc === null)
    return (
      <div className='flex flex-col gap-3 p-4'>
        <Skeleton className='h-6 w-2/3' />
        <Skeleton className='h-4 w-full' />
        <Skeleton className='h-4 w-11/12' />
        <Skeleton className='h-4 w-4/5' />
      </div>
    )
  return (
    <iframe
      title={props.file.name}
      sandbox=''
      srcDoc={srcDoc}
      className='size-full min-h-full border-0 bg-white'
    />
  )
}
