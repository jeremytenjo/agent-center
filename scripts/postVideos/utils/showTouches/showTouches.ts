import type { Page } from '@playwright/test'

/**
 * A phone has no pointer, so the page shows a soft dot where each tap or drag
 * lands, following Playwright's real mouse and touch events. It ignores pointer
 * events, so it never changes what a tap hits.
 */
function installTouches(): void {
  const id = 'post-video-touch'
  const dot = () => {
    const existing = document.getElementById(id)
    if (existing) return existing
    const created = document.createElement('div')
    created.id = id
    Object.assign(created.style, {
      position: 'fixed',
      left: '0px',
      top: '0px',
      width: '44px',
      height: '44px',
      marginLeft: '-22px',
      marginTop: '-22px',
      borderRadius: '9999px',
      background: 'rgb(255 255 255 / 0.35)',
      border: '1.5px solid rgb(255 255 255 / 0.55)',
      zIndex: '2147483647',
      pointerEvents: 'none',
      opacity: '0',
      transition: 'opacity 160ms ease-out, scale 160ms ease-out',
      scale: '0.8',
    })
    document.body.appendChild(created)
    return created
  }
  let down = false
  const place = (x: number, y: number) => {
    dot().style.transform = `translate(${x}px, ${y}px)`
  }
  window.addEventListener(
    'pointerdown',
    (event) => {
      down = true
      place(event.clientX, event.clientY)
      Object.assign(dot().style, { opacity: '1', scale: '1' })
    },
    true,
  )
  window.addEventListener(
    'pointermove',
    (event) => {
      if (down) place(event.clientX, event.clientY)
    },
    true,
  )
  const lift = () => {
    down = false
    Object.assign(dot().style, { opacity: '0', scale: '0.8' })
  }
  window.addEventListener('pointerup', lift, true)
  window.addEventListener('pointercancel', lift, true)
}

export async function showTouches(props: { page: Page }): Promise<void> {
  await props.page.addInitScript(installTouches)
  await props.page.evaluate(installTouches)
}
