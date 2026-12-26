import { useEffect, useRef, useState, type DependencyList } from 'react'

/** Distance from the bottom, in pixels, that still counts as "at the bottom". */
const bottomThreshold = 80

/**
 * Keeps a scrolling message list pinned to its newest content while the reader
 * is at the bottom. Any growth follows: new messages, text streaming into the
 * last one, expanded activity, and late layout such as images or highlighted
 * code. Only the reader scrolling up pauses following, so new output does not
 * yank them away; `atBottom` turns false so a scroll-to-latest control can show.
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
  const lastScrollTop = useRef(0)
  const [atBottom, setAtBottom] = useState(true)
  const [progress, setProgress] = useState(1)
  /** How far down the reader is, from 0 (top) to 1 (bottom), in 1% steps. */
  const measure = (): void => {
    const element = ref.current
    if (!element) return
    const range = element.scrollHeight - element.clientHeight
    const ratio = range > 0 ? element.scrollTop / range : 1
    setProgress(Math.round(Math.min(1, Math.max(0, ratio)) * 100) / 100)
  }
  const scrollToEnd = (): void => {
    const element = ref.current
    if (!element || !stick.current) return
    element.scrollTop = element.scrollHeight
    lastScrollTop.current = element.scrollTop
  }
  const follow = (): void => {
    stick.current = true
    setAtBottom(true)
  }

  useEffect(() => {
    follow()
    scrollToEnd()
  }, [props.resetKey])
  useEffect(scrollToEnd, props.contentDeps)

  // Content can grow without a new message (streaming text, expanded steps,
  // images); follow every size change while the reader is at the bottom.
  useEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const resize = new ResizeObserver(() => {
      scrollToEnd()
      measure()
    })
    const observeChildren = (): void => {
      resize.disconnect()
      resize.observe(element)
      for (const child of element.children) resize.observe(child)
    }
    observeChildren()
    const mutations =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver((records) => {
            if (records.some((record) => record.target === element)) observeChildren()
            scrollToEnd()
            measure()
          })
    mutations?.observe(element, { childList: true, subtree: true, characterData: true })
    return () => {
      resize.disconnect()
      mutations?.disconnect()
    }
  }, [ref.current])

  return {
    ref,
    atBottom,
    /** Scroll position from 0 (top) to 1 (bottom), for a progress indicator. */
    progress,
    /** Call before adding the reader's own message so it scrolls into view. */
    follow,
    onScroll: (): void => {
      const element = ref.current
      if (!element) return
      const top = element.scrollTop
      const bottom = element.scrollHeight - top - element.clientHeight < bottomThreshold
      // Growing content leaves scrollTop alone, so only a move up means the
      // reader left the bottom; reaching the bottom again resumes following.
      if (bottom) stick.current = true
      else if (top < lastScrollTop.current) stick.current = false
      lastScrollTop.current = top
      setAtBottom(stick.current)
      measure()
    },
    scrollToLatest: (): void => {
      follow()
      const element = ref.current
      if (element) element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
    },
  }
}
