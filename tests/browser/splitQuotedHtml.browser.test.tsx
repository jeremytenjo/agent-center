import { expect, test } from 'vitest'

import { splitQuotedHtml } from '../../src/modules/email/ui/utils/splitQuotedHtml/splitQuotedHtml'

const bodyText = (html: string): string =>
  new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() ?? ''

test('an Apple Mail reply keeps only what its sender wrote', () => {
  const html = `<html><body><div dir="ltr">We booked the house inspection.</div><div dir="ltr"><br><blockquote type="cite">On Dec 20, 2026, at 9:18 PM, Jenny wrote:<br><br></blockquote></div><blockquote type="cite"><div style="color: #000000">I got the letter.<hr id="zwchr"><b>From:</b> Jeremy</div></blockquote></body></html>`
  const { mainHtml, hasQuote } = splitQuotedHtml({ html })
  expect(hasQuote).toBe(true)
  expect(bodyText(mainHtml)).toBe('We booked the house inspection.')
  expect(mainHtml).not.toContain('<blockquote')
})

test('a Gmail reply cuts at its quote container', () => {
  const html = `<div dir="ltr">Sounds good.</div><br><div class="gmail_quote gmail_quote_container"><div class="gmail_attr">On Mon, Dec 21 wrote:</div><blockquote class="gmail_quote">Earlier</blockquote></div>`
  const { mainHtml, hasQuote } = splitQuotedHtml({ html })
  expect(hasQuote).toBe(true)
  expect(bodyText(mainHtml)).toBe('Sounds good.')
})

test('a Zimbra reply cuts at its header rule', () => {
  const html = `<div style="font-family: arial; color: #000000"><div>I got the letter.</div><div>J</div><br><hr id="zwchr"><div><b>From:</b> "Jeremy Tenjo"</div><div>Hey Mom,</div></div>`
  const { mainHtml, hasQuote } = splitQuotedHtml({ html })
  expect(hasQuote).toBe(true)
  expect(bodyText(mainHtml)).toBe('I got the letter.J')
  // The sender's own styling stays.
  expect(mainHtml).toContain('color: #000000')
})

test('messages without a quote, or that are only a quote, stay whole', () => {
  const plain = '<div>Just a note.</div>'
  expect(splitQuotedHtml({ html: plain })).toEqual({ mainHtml: plain, hasQuote: false })
  const forward = '<blockquote type="cite">Forwarded text</blockquote>'
  expect(splitQuotedHtml({ html: forward })).toEqual({
    mainHtml: forward,
    hasQuote: false,
  })
})
