type Piece = { text: string; joiner: string }

/**
 * Splits one post into the fewest parts that fit a platform's length limit,
 * breaking at paragraphs first, then sentences, then words. `measure` is the
 * platform's own length rule (for example X's weighted characters).
 */
export function splitPostForLength(props: {
  text: string
  maxLength: number
  measure: (text: string) => number
}): { parts: string[] } {
  if (props.measure(props.text) <= props.maxLength) return { parts: [props.text] }
  const fits = (text: string) => props.measure(text) <= props.maxLength
  const pieces: Piece[] = props.text
    .split(/\n{2,}/)
    .filter((paragraph) => paragraph.trim())
    .flatMap((paragraph) => {
      const units = fits(paragraph)
        ? [paragraph]
        : (paragraph.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [paragraph])
            .map((sentence) => sentence.trim())
            .filter(Boolean)
            .flatMap((sentence) =>
              fits(sentence) ? [sentence] : words({ text: sentence, fits }),
            )
      return units.map((text, index) => ({ text, joiner: index === 0 ? '\n\n' : ' ' }))
    })
  const parts = pieces.reduce<string[]>((packed, piece) => {
    const last = packed[packed.length - 1]
    if (last !== undefined && fits(last + piece.joiner + piece.text))
      packed[packed.length - 1] = last + piece.joiner + piece.text
    else packed.push(piece.text)
    return packed
  }, [])
  return { parts }
}

function words(props: { text: string; fits: (text: string) => boolean }): string[] {
  return props.text.split(/\s+/).reduce<string[]>((lines, word) => {
    const last = lines[lines.length - 1]
    if (last !== undefined && props.fits(last + ' ' + word))
      lines[lines.length - 1] = last + ' ' + word
    else lines.push(word)
    return lines
  }, [])
}
