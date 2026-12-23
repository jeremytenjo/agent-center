import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'

import { Skeleton } from '../../../../../components/ui/skeleton'

type PdfModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs')

let pdfModule: Promise<PdfModule> | undefined

/**
 * Loads pdf.js once, on first use. The legacy build keeps older iOS Safari
 * versions working, since installed PWAs lag behind the latest WebKit.
 */
const loadPdfJs = (): Promise<PdfModule> => {
  pdfModule ??= Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ])
    .then(([pdfjs, worker]) => {
      const workerUrl = new URL(worker.default, window.location.href)
      if (workerUrl.protocol === 'http:' || workerUrl.protocol === 'https:')
        workerUrl.searchParams.set('v', '2')
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.href
      return pdfjs
    })
    .catch((reason) => {
      pdfModule = undefined
      throw reason
    })
  return pdfModule
}

/** Renders one page into a canvas sized to the column, only once it nears the viewport. */
function PdfPage(props: { pdf: PDFDocumentProxy; pageNumber: number; width: number }) {
  const holderRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [aspect, setAspect] = useState(1.294)
  const [visible, setVisible] = useState(props.pageNumber <= 2)
  const [rendered, setRendered] = useState(false)

  useEffect(() => {
    const holder = holderRef.current
    if (!holder || visible) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setVisible(true)
      },
      { rootMargin: '600px 0px' },
    )
    observer.observe(holder)
    return () => observer.disconnect()
  }, [visible])

  useEffect(() => {
    if (!visible || props.width <= 0) return
    let cancelled = false
    let task: { cancel: () => void; promise: Promise<void> } | undefined
    void props.pdf.getPage(props.pageNumber).then((page) => {
      if (cancelled) return
      const base = page.getViewport({ scale: 1 })
      setAspect(base.height / base.width)
      // Cap the backing store: iOS kills pages whose canvases use too much memory.
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      const viewport = page.getViewport({ scale: (props.width / base.width) * ratio })
      const canvas = canvasRef.current
      if (!canvas) return
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      task = page.render({ canvas, viewport })
      task.promise.then(
        () => {
          if (!cancelled) setRendered(true)
        },
        () => undefined,
      )
    })
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [visible, props.pdf, props.pageNumber, props.width])

  return (
    <div
      ref={holderRef}
      className='relative w-full overflow-hidden rounded-md bg-white shadow-sm'
      style={{ aspectRatio: `1 / ${aspect}` }}
    >
      {!rendered ? <Skeleton className='absolute inset-0 rounded-none bg-muted' /> : null}
      <canvas
        ref={canvasRef}
        aria-label={`Page ${props.pageNumber}`}
        className='relative block size-full'
      />
    </div>
  )
}

/** Every page of a PDF, stacked to scroll, rendered with pdf.js. */
export function PdfPreview(props: { file: File }) {
  const columnRef = useRef<HTMLDivElement>(null)
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    let cancelled = false
    let task: { destroy: () => Promise<void> } | undefined
    void (async () => {
      try {
        const pdfjs = await loadPdfJs()
        const data = new Uint8Array(await props.file.arrayBuffer())
        if (cancelled) return
        const loading = pdfjs.getDocument({ data })
        task = loading
        const loaded = await loading.promise
        if (!cancelled) setPdf(loaded)
      } catch (reason) {
        if (!cancelled)
          setError(reason instanceof Error ? reason.message : 'Could not open this PDF.')
      }
    })()
    return () => {
      cancelled = true
      // Destroying the loading task frees the document and its worker.
      void task?.destroy()
    }
  }, [props.file])

  useEffect(() => {
    const column = columnRef.current
    if (!column) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width))
    })
    observer.observe(column)
    return () => observer.disconnect()
  }, [])

  if (error)
    return (
      <p className='p-8 text-center text-sm text-pretty text-muted-foreground'>{error}</p>
    )

  return (
    <div ref={columnRef} className='mx-auto flex w-full max-w-3xl flex-col gap-3 p-3'>
      {pdf ? (
        Array.from({ length: pdf.numPages }, (_, index) => (
          <PdfPage key={index} pdf={pdf} pageNumber={index + 1} width={width} />
        ))
      ) : (
        <Skeleton className='aspect-[1/1.294] w-full rounded-md' />
      )}
    </div>
  )
}
