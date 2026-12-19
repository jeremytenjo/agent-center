import { Fragment, useEffect, useMemo, useRef, useState } from 'react'

import { cn } from '../../../../lib/utils'
import { openGlobalBrowser } from '../../../../lib/workspaceBrowser/workspaceBrowser'
import {
  buildEmailSrcDoc,
  isRichEmailHtml,
} from './utils/buildEmailSrcDoc/buildEmailSrcDoc'
import { openEmailLinkInBrowser } from './utils/openEmailLink/openEmailLink'
import { parseRawMime } from './utils/parseRawMime/parseRawMime'
import { sanitizeEmailHtml } from './utils/sanitizeEmailHtml/sanitizeEmailHtml'

export type EmailMessageBodyProps = {
  html?: string
  text?: string
  rawMime?: string
  fallback?: string
  className?: string
  title?: string
}

const URL_SPLIT_REGEX = /(https?:\/\/[^\s<>()]+|mailto:[^\s<>()]+)/gi
const TRAILING_PUNCTUATION = /[.,;:!?)]+$/

function PlainTextWithLinks(props: { text: string; className?: string }) {
  const segments = props.text.split(URL_SPLIT_REGEX)
  return (
    <div className={cn('whitespace-pre-wrap break-words', props.className)}>
      {segments.map((segment, index) => {
        if (!segment) return null
        if (/^(https?:\/\/|mailto:)/i.test(segment)) {
          const trailingMatch = segment.match(TRAILING_PUNCTUATION)
          const trailing = trailingMatch?.[0] ?? ''
          const href = trailing ? segment.slice(0, -trailing.length) : segment
          const isMailto = /^mailto:/i.test(href)
          return (
            <Fragment key={index}>
              <a
                href={href}
                {...(isMailto ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
                className='underline underline-offset-2 hover:opacity-80'
                onClick={(event) => {
                  if (openGlobalBrowser({ url: href }).handled) event.preventDefault()
                }}
              >
                {href}
              </a>
              {trailing}
            </Fragment>
          )
        }
        return <Fragment key={index}>{segment}</Fragment>
      })}
    </div>
  )
}

/**
 * Reusable email message renderer for both Agent Center and the phone PWA.
 * Supports HTML payloads, raw RFC 822 MIME (via postal-mime), DOMPurify
 * sanitization, and height-synced rendering inside a script-free sandboxed iframe.
 */
export function EmailMessageBody(props: EmailMessageBodyProps) {
  const [parsedMime, setParsedMime] = useState<{ html?: string; text?: string } | null>(
    null,
  )
  const [iframeHeight, setIframeHeight] = useState<number>(64)
  const [hostTextColor, setHostTextColor] = useState<string | undefined>(undefined)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (!props.rawMime || props.html) {
      setParsedMime(null)
      return
    }
    let cancelled = false
    void parseRawMime({ rawMime: props.rawMime })
      .then((result) => {
        if (!cancelled) setParsedMime(result)
      })
      .catch(() => {
        if (!cancelled) setParsedMime(null)
      })
    return () => {
      cancelled = true
    }
  }, [props.rawMime, props.html])

  const effectiveHtml = props.html || parsedMime?.html || ''
  const effectiveText = props.text || parsedMime?.text || props.fallback || ''

  const sanitized = useMemo(
    () => (effectiveHtml ? sanitizeEmailHtml({ html: effectiveHtml }) : { html: '' }),
    [effectiveHtml],
  )
  const sanitizedHtml = sanitized.html
  const bodyBackground = sanitized.bodyBackground

  const rich = useMemo(
    () => (sanitizedHtml ? isRichEmailHtml({ html: sanitizedHtml }).rich : false),
    [sanitizedHtml],
  )

  useEffect(() => {
    if (!sanitizedHtml || rich) return
    const updateColor = (): void => {
      if (!containerRef.current) return
      const computed = window.getComputedStyle(containerRef.current).color
      if (computed) setHostTextColor(computed)
    }
    updateColor()
    const observer = new MutationObserver(updateColor)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'style'],
    })
    return () => observer.disconnect()
  }, [sanitizedHtml, rich])

  const srcDoc = useMemo(() => {
    if (!sanitizedHtml) return ''
    return buildEmailSrcDoc({
      sanitizedHtml,
      rich,
      ...(hostTextColor ? { textColor: hostTextColor } : {}),
      ...(bodyBackground ? { background: bodyBackground } : {}),
    }).srcDoc
  }, [sanitizedHtml, rich, hostTextColor, bodyBackground])

  useEffect(() => {
    return () => {
      cleanupRef.current?.()
      cleanupRef.current = null
    }
  }, [srcDoc])

  const measureIframe = (): void => {
    const iframe = iframeRef.current
    const body = iframe?.contentDocument?.body
    if (!body) return
    // Measure the body, never the document: the document is at least as tall as
    // the iframe, so including it would only ever let the height grow.
    const nextHeight = Math.max(
      Math.ceil(body.getBoundingClientRect().height),
      body.scrollHeight,
      24,
    )
    setIframeHeight(nextHeight)
  }

  const handleIframeLoad = (): void => {
    cleanupRef.current?.()
    cleanupRef.current = null

    const iframe = iframeRef.current
    const doc = iframe?.contentDocument
    if (!doc) return

    measureIframe()

    const cleanups: (() => void)[] = []

    if (typeof ResizeObserver !== 'undefined' && doc.body) {
      const resizeObserver = new ResizeObserver(() => {
        measureIframe()
      })
      resizeObserver.observe(doc.body)
      cleanups.push(() => resizeObserver.disconnect())
    }

    const images = Array.from(doc.querySelectorAll('img'))
    images.forEach((img) => {
      if (img.complete) return
      const onFinish = (): void => measureIframe()
      img.addEventListener('load', onFinish)
      img.addEventListener('error', onFinish)
      cleanups.push(() => {
        img.removeEventListener('load', onFinish)
        img.removeEventListener('error', onFinish)
      })
    })

    const onClick = (event: MouseEvent): void => {
      if (event.defaultPrevented || event.button !== 0) return
      const target = event.target as {
        closest?: (selector: string) => Element | null
        parentElement?: Element | null
      } | null
      const anchor =
        target?.closest?.('a[href]') ?? target?.parentElement?.closest?.('a[href]')
      if (!anchor) return
      const href = anchor.getAttribute('href')?.trim()
      if (!href) return
      if (
        openGlobalBrowser({ url: href }).handled ||
        openEmailLinkInBrowser({ url: href }).handled
      ) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    doc.addEventListener('click', onClick)
    cleanups.push(() => doc.removeEventListener('click', onClick))

    const rafId = window.requestAnimationFrame(() => measureIframe())
    cleanups.push(() => window.cancelAnimationFrame(rafId))

    cleanupRef.current = () => {
      cleanups.forEach((fn) => fn())
    }
  }

  if (!sanitizedHtml) {
    return <PlainTextWithLinks text={effectiveText} className={props.className} />
  }

  return (
    <div
      ref={containerRef}
      className={cn(
        'w-full min-w-0',
        rich && 'overflow-hidden rounded-lg bg-white ring-1 ring-border/40',
        props.className,
      )}
      style={rich && bodyBackground ? { backgroundColor: bodyBackground } : undefined}
    >
      <iframe
        ref={iframeRef}
        title={props.title ?? 'Email message content'}
        srcDoc={srcDoc}
        sandbox='allow-same-origin allow-popups allow-popups-to-escape-sandbox'
        referrerPolicy='no-referrer'
        loading='lazy'
        onLoad={handleIframeLoad}
        className='block w-full border-0 bg-transparent'
        style={{ height: `${iframeHeight}px` }}
      />
    </div>
  )
}
