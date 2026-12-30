/** Measure intrinsic content against a collapsed viewport, never the previous frame height. */
export function measureEmailFrame(props: { iframe: HTMLIFrameElement }): {
  height: number
} {
  const body = props.iframe.contentDocument?.body
  if (!body) return { height: 24 }
  const previous = props.iframe.style.height
  try {
    // A descendant's 100vh (or percentage table height) must not feed the last
    // measurement back into the next one. Restore before the browser paints.
    props.iframe.style.height = '0px'
    return {
      height: Math.max(
        24,
        Math.ceil(body.getBoundingClientRect().height),
        body.scrollHeight,
      ),
    }
  } finally {
    props.iframe.style.height = previous
  }
}
