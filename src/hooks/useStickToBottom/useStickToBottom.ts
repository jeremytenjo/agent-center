import { useEffect, useRef, useState } from 'react'
import type { DependencyList } from 'react'

/** Distance from the bottom, in pixels, that still counts as "at the bottom". */
const bottomThreshold = 80

/**
 * Keeps a scrolling message list pinned to its newest content while the reader
 * is at the bottom. Scrolling up pauses following so new output does not yank
 * the reader away; `atBottom` turns false so a scroll-to-latest control can show.
 */
export function useStickToBottom(props: {
  /** Values that change when new content arrives. */
  contentDeps: DependencyList
  /** Changing this (for example the conversation id) starts following again. */
  resetKey?: unknown
}) {
  /** Attach to the scroll container. */
  const ref = useRef<HTMLDivElement | null>(null)
  const stick = useRef(true)
  const [atBottom, setAtBottom] = useState(true)
  const follow = (): void => {
    stick.current = true
    setAtBottom(true)
  }

  useEffect(follow, [props.resetKey])
  useEffect(() => {
    if (!stick.current) return
    const element = ref.current
    if (element) element.scrollTop = element.scrollHeight
  }, props.contentDeps)

  return {
    ref,
    atBottom,
    /** Call before adding the reader's own message so it scrolls into view. */
    follow,
    onScroll: (): void => {
      const element = ref.current
      if (!element) return
      const bottom =
        element.scrollHeight - element.scrollTop - element.clientHeight < bottomThreshold
      stick.current = bottom
      setAtBottom(bottom)
    },
    scrollToLatest: (): void => {
      follow()
      const element = ref.current
      if (element) element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
    },
  }
}
