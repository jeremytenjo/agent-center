import type { FitAddon } from '@xterm/addon-fit'

/** Keeps the terminal fitted to its panel and reports size changes, debounced. */
export function attachTerminalFit(props: {
  element: HTMLElement
  fit: FitAddon
  isDisposed: () => boolean
  sendResize: () => void
}): { dispose: () => void } {
  const { element, fit, sendResize } = props
  let resizeTimer: ReturnType<typeof setTimeout> | undefined
  const scheduleResize = () => {
    if (resizeTimer) clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      resizeTimer = undefined
      sendResize()
    }, 120)
  }
  const resize = () => {
    if (element.clientWidth === 0 || element.clientHeight === 0) return
    fit.fit()
    scheduleResize()
  }
  // Dockview can reveal a terminal panel without changing the xterm element's
  // size. Refit on the next few frames so rows always fill the panel after
  // tabs, splitters, or the window settle.
  let burstFrame = 0
  const fitBurst = () => {
    if (props.isDisposed()) return
    let remaining = 8
    const tick = () => {
      burstFrame = 0
      if (props.isDisposed()) return
      resize()
      remaining -= 1
      if (remaining > 0) burstFrame = requestAnimationFrame(tick)
    }
    burstFrame = requestAnimationFrame(tick)
  }
  const refit = () => {
    if (props.isDisposed()) return
    if (!burstFrame) fitBurst()
  }
  window.addEventListener('workspace-show-panel', refit)
  window.addEventListener('workspace-preview-update', refit)
  window.addEventListener('resize', refit)
  const initialRefit = window.setTimeout(refit, 250)
  const observer = new ResizeObserver(resize)
  observer.observe(element)
  if (element.parentElement) observer.observe(element.parentElement)
  void document.fonts.ready.then(() => {
    if (!props.isDisposed()) resize()
  })
  return {
    dispose: () => {
      window.removeEventListener('workspace-show-panel', refit)
      window.removeEventListener('workspace-preview-update', refit)
      window.removeEventListener('resize', refit)
      window.clearTimeout(initialRefit)
      if (burstFrame) cancelAnimationFrame(burstFrame)
      observer.disconnect()
      if (resizeTimer) clearTimeout(resizeTimer)
    },
  }
}
