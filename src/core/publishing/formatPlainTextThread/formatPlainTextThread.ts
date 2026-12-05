import { markdownToPlainText } from '../markdownToPlainText/markdownToPlainText'
import { splitPostForLength } from '../splitPostForLength/splitPostForLength'

/**
 * Formats Markdown segments for a plain-text platform with a per-post limit:
 * each segment becomes plain text, and a segment over the limit becomes a
 * thread. `measure` is the platform's own length rule.
 */
export function formatPlainTextThread(props: {
  text: string[]
  platform: string
  maxLength: number
  measure: (text: string) => number
}): { text: string[]; warnings: string[] } {
  const warnings: string[] = []
  let removedImages = 0
  const text = props.text.flatMap((segment, index) => {
    const plain = markdownToPlainText({ markdown: segment })
    removedImages += plain.removedImages
    const { parts } = splitPostForLength({
      text: plain.text,
      maxLength: props.maxLength,
      measure: props.measure,
    })
    if (parts.length > 1)
      warnings.push(
        `Post ${index + 1} was split into ${parts.length} posts to fit ${props.platform}'s ${props.maxLength}-character limit.`,
      )
    return parts
  })
  if (removedImages)
    warnings.push(
      `${props.platform} posts are plain text, so inline images were removed. Select them as media to attach them.`,
    )
  return { text, warnings }
}
