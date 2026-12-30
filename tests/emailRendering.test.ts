import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import { parseEmailPayload } from '../src/modules/email/core/parseEmailPayload/parseEmailPayload'
import {
  buildEmailSrcDoc,
  isRichEmailHtml,
} from '../src/modules/email/ui/EmailMessageBody/utils/buildEmailSrcDoc/buildEmailSrcDoc'
import {
  isIosStandaloneWebApp,
  openEmailLinkInBrowser,
  safariExternalUrl,
} from '../src/modules/email/ui/EmailMessageBody/utils/openEmailLink/openEmailLink'
import { extractEmailBodyBackground } from '../src/modules/email/ui/EmailMessageBody/utils/sanitizeEmailHtml/sanitizeEmailHtml'
import { emailMessageSchema } from '../src/schemas/email.schema'

const encodeBase64Url = (value: string): string =>
  Buffer.from(value, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

test('parseEmailPayload preserves both text/plain and text/html from Gmail multipart payloads', async () => {
  const plain =
    'See the *migration guide* ( https://help.openai.com/en/articles/20001600 )'
  const html =
    '<p>See the <a href="https://help.openai.com/en/articles/20001600">migration guide</a>.</p>'

  const result = await parseEmailPayload({
    payload: {
      mimeType: 'multipart/alternative',
      parts: [
        { mimeType: 'text/plain', body: { data: encodeBase64Url(plain) } },
        { mimeType: 'text/html', body: { data: encodeBase64Url(html) } },
      ],
    },
  })

  assert.equal(result.body, plain)
  assert.equal(result.html, html)
  assert.deepEqual(result.attachments, [])
})

test('parseEmailPayload resolves inline cid: images in Gmail HTML payloads', async () => {
  const html = '<img src="cid:logo@example.com" alt="Logo" />'
  const pngBytes = Buffer.from([137, 80, 78, 71])
  const pngBase64Url = pngBytes
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

  const result = await parseEmailPayload({
    payload: {
      mimeType: 'multipart/related',
      parts: [
        { mimeType: 'text/html', body: { data: encodeBase64Url(html) } },
        {
          mimeType: 'image/png',
          filename: 'logo.png',
          headers: [{ name: 'Content-ID', value: '<logo@example.com>' }],
          body: { data: pngBase64Url, size: pngBytes.length },
        },
      ],
    },
  })

  assert.equal(
    result.html,
    `<img src="data:image/png;base64,${pngBytes.toString('base64')}" alt="Logo" />`,
  )
  assert.equal(result.attachments.length, 1)
  assert.equal(result.attachments[0]?.filename, 'logo.png')
})

test('parseEmailPayload fetches inline images Gmail sends only by attachment id', async () => {
  const html =
    '<p>Hi</p><img src="cid:banner@example.com" /><img src="cid:big@example.com" />'
  const pngBytes = Buffer.from([137, 80, 78, 71])
  const pngBase64Url = pngBytes.toString('base64').replace(/=+$/, '')
  const fetched: string[] = []
  const result = await parseEmailPayload({
    payload: {
      mimeType: 'multipart/related',
      parts: [
        { mimeType: 'text/html', body: { data: encodeBase64Url(html) } },
        {
          mimeType: 'image/png',
          filename: 'image.png',
          headers: [{ name: 'Content-ID', value: '<banner@example.com>' }],
          body: { attachmentId: 'att-banner', size: 231_000 },
        },
        {
          // Past the size budget, so it stays an attachment and is not fetched.
          mimeType: 'image/png',
          filename: 'huge.png',
          headers: [{ name: 'Content-ID', value: '<big@example.com>' }],
          body: { attachmentId: 'att-big', size: 50 * 1024 * 1024 },
        },
        {
          // Not referenced by the HTML, so it is not fetched either.
          mimeType: 'image/png',
          filename: 'unused.png',
          headers: [{ name: 'Content-ID', value: '<unused@example.com>' }],
          body: { attachmentId: 'att-unused', size: 10 },
        },
      ],
    },
    fetchAttachment: async (attachmentId) => {
      fetched.push(attachmentId)
      return pngBase64Url
    },
  })

  assert.deepEqual(fetched, ['att-banner'])
  assert.equal(
    result.html,
    `<p>Hi</p><img src="data:image/png;base64,${pngBytes.toString('base64')}" /><img src="cid:big@example.com" />`,
  )
  assert.equal(result.attachments.length, 3)
})

test('parseEmailPayload parses raw RFC 822 MIME via postal-mime', async () => {
  const rawMime = [
    'From: OpenAI <noreply@openai.com>',
    'To: user@example.com',
    'Subject: Migration Notice',
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="b1"',
    '',
    '--b1',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    'Plain fallback text',
    '--b1',
    'Content-Type: text/html; charset="UTF-8"',
    '',
    '<div><strong>Formatted HTML</strong></div>',
    '--b1--',
  ].join('\r\n')

  const result = await parseEmailPayload({ raw: encodeBase64Url(rawMime) })

  assert.equal(result.body, 'Plain fallback text')
  assert.equal(result.html, '<div><strong>Formatted HTML</strong></div>')
})

test('buildEmailSrcDoc enforces CSP and adapts surface for rich vs simple HTML', () => {
  const richHtml = '<table bgcolor="#ffffff"><tr><td>Newsletter</td></tr></table>'
  const simpleHtml = '<div dir="ltr"><p>Sounds good, see you at 3!</p></div>'

  assert.equal(isRichEmailHtml({ html: richHtml }).rich, true)
  assert.equal(isRichEmailHtml({ html: simpleHtml }).rich, false)
  // Default black or gray ink and white or transparent backgrounds stay plain:
  // dark mode replaces them.
  assert.equal(
    isRichEmailHtml({
      html: '<div style="font-family: arial; color: #000000"><p>I got the letter.</p><hr></div>',
    }).rich,
    false,
  )
  assert.equal(
    isRichEmailHtml({ html: '<font color="#000000">I got the letter.</font>' }).rich,
    false,
  )
  assert.equal(
    isRichEmailHtml({
      html: '<div dir="ltr"><span style="color:rgb(34,34,34);background-color:rgb(255,255,255)">Hello,</span></div>',
    }).rich,
    false,
  )
  // Colored text or backgrounds keep the light canvas they were designed for.
  assert.equal(
    isRichEmailHtml({ html: '<p style="color: #c2410c">Sale ends today</p>' }).rich,
    true,
  )
  assert.equal(
    isRichEmailHtml({ html: '<div style="background-color: #fde68a">Note</div>' }).rich,
    true,
  )

  const { srcDoc: richDoc } = buildEmailSrcDoc({
    sanitizedHtml: richHtml,
    rich: true,
  })
  assert.match(richDoc, /Content-Security-Policy/)
  assert.match(richDoc, /default-src 'none'/)
  assert.match(richDoc, /background: #ffffff/)
  assert.match(richDoc, /<base target="_blank" \/>/)

  const { srcDoc: simpleDoc } = buildEmailSrcDoc({
    sanitizedHtml: simpleHtml,
    rich: false,
    textColor: 'rgb(240, 240, 240)',
  })
  assert.match(simpleDoc, /background: transparent/)
  assert.match(simpleDoc, /color: rgb\(240, 240, 240\)/)
  // Plain mail's own default ink follows the app's text color.
  assert.match(simpleDoc, /body \*:not\(a\) \{ color: inherit !important;/)
  assert.doesNotMatch(richDoc, /color: inherit !important/)
})

test('extractEmailBodyBackground keeps the email body color that sanitizing drops', () => {
  const read = (html: string) => extractEmailBodyBackground({ html }).background
  assert.equal(read('<html><body bgcolor="#000000"><p>Hi</p></body></html>'), '#000000')
  assert.equal(
    read('<body style="margin:0; background-color: rgb(0, 0, 0) !important;">'),
    'rgb(0, 0, 0)',
  )
  assert.equal(read("<body style='background:black'>"), 'black')
  assert.equal(read('<body>'), undefined)
  assert.equal(read('<p>No body tag</p>'), undefined)
  assert.equal(read('<body style="background: url(https://x.test/a.png)">'), undefined)
  assert.equal(read('<body style="background: transparent">'), undefined)
})

test('buildEmailSrcDoc paints the email body color and never stretches to the viewport', () => {
  const { srcDoc } = buildEmailSrcDoc({
    sanitizedHtml: '<table><tr><td>Hi</td></tr></table>',
    rich: true,
    background: '#000000',
  })
  assert.match(srcDoc, /background: #000000/)
  assert.doesNotMatch(srcDoc, /background: #ffffff/)
  assert.match(
    srcDoc,
    /:root, html > body \{ height: auto !important; min-height: 0 !important; \}/,
  )
})

test('emailMessageSchema accepts optional html and rawMime fields', () => {
  const parsed = emailMessageSchema.parse({
    id: 'msg-1',
    threadId: 'thr-1',
    from: 'OpenAI <noreply@openai.com>',
    to: 'user@example.com',
    subject: 'Update',
    date: '2026-12-18T10:00:00Z',
    snippet: 'Please migrate',
    body: 'Please migrate',
    html: '<p>Please migrate</p>',
    labelIds: ['INBOX'],
    attachments: [],
  })

  assert.equal(parsed.html, '<p>Please migrate</p>')
})

test('openEmailLinkInBrowser opens external links from the top-level document and ignores unsafe or fragment links', () => {
  const clicked: { href: string; target: string; rel: string; removed: boolean }[] = []
  const previousDocument = globalThis.document
  ;(globalThis as unknown as { document: unknown }).document = {
    createElement: () => {
      const entry = {
        href: '',
        target: '',
        rel: '',
        style: { display: '' },
        removed: false,
        click: () => {
          clicked.push({
            href: entry.href,
            target: entry.target,
            rel: entry.rel,
            removed: entry.removed,
          })
        },
        remove: () => {
          entry.removed = true
        },
      }
      return entry
    },
    body: {
      appendChild: () => undefined,
    },
  }

  try {
    assert.equal(
      openEmailLinkInBrowser({ url: 'https://example.com/offer' }).handled,
      true,
    )
    assert.equal(openEmailLinkInBrowser({ url: 'mailto:hi@example.com' }).handled, true)
    assert.equal(openEmailLinkInBrowser({ url: '#section-1' }).handled, false)
    assert.equal(openEmailLinkInBrowser({ url: 'javascript:alert(1)' }).handled, false)
  } finally {
    ;(globalThis as unknown as { document: unknown }).document = previousDocument
  }

  assert.deepEqual(clicked, [
    {
      href: 'https://example.com/offer',
      target: '_blank',
      rel: 'noopener noreferrer',
      removed: false,
    },
    {
      href: 'mailto:hi@example.com',
      target: '',
      rel: '',
      removed: false,
    },
  ])
})

test('openEmailLinkInBrowser hands http links to Safari itself in an iOS home screen web app', () => {
  const clicked: { href: string; target: string }[] = []
  const previousDocument = globalThis.document
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  ;(globalThis as unknown as { document: unknown }).document = {
    createElement: () => {
      const entry = {
        href: '',
        target: '',
        rel: '',
        style: { display: '' },
        click: () => clicked.push({ href: entry.href, target: entry.target }),
        remove: () => undefined,
      }
      return entry
    },
    body: { appendChild: () => undefined },
  }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      standalone: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    },
  })

  try {
    assert.equal(isIosStandaloneWebApp(), true)
    assert.equal(
      openEmailLinkInBrowser({ url: 'https://example.com/offer' }).handled,
      true,
    )
    assert.equal(openEmailLinkInBrowser({ url: 'mailto:hi@example.com' }).handled, true)
  } finally {
    ;(globalThis as unknown as { document: unknown }).document = previousDocument
    if (previousNavigator)
      Object.defineProperty(globalThis, 'navigator', previousNavigator)
    else delete (globalThis as { navigator?: unknown }).navigator
  }

  assert.deepEqual(clicked, [
    { href: 'x-safari-https://example.com/offer', target: '' },
    { href: 'mailto:hi@example.com', target: '' },
  ])
  assert.equal(
    safariExternalUrl({ url: 'https://example.com/offer' }),
    'https://example.com/offer',
  )
})
