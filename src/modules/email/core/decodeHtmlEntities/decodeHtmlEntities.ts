const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

/**
 * Turns HTML character references into text. Gmail sends snippets HTML-escaped
 * (`You&#39;re`), and stripped HTML bodies carry them too. Unknown names stay
 * as written; numeric references outside Unicode are left alone.
 */
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, ref: string) => {
    if (ref.startsWith('#')) {
      const hex = ref[1] === 'x' || ref[1] === 'X'
      const code = Number.parseInt(ref.slice(hex ? 2 : 1), hex ? 16 : 10)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    return NAMED[ref.toLowerCase()] ?? match
  })
}
