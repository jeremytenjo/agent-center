import type { Page } from '@playwright/test'

/**
 * The screencast captures the page, not the system pointer, so the page draws a
 * macOS arrow that follows Playwright's real mouse events. It ignores pointer
 * events, so it never changes what a click hits.
 */
function installCursor(): void {
  const id = 'post-video-cursor'
  const mount = () => {
    if (document.getElementById(id) || !document.body) return
    const cursor = document.createElement('div')
    cursor.id = id
    cursor.innerHTML =
      '<svg width="22" height="30" viewBox="0 0 22 30" xmlns="http://www.w3.org/2000/svg"><path d="M2 2 L2 24 L7.5 18.8 L11.3 27.5 L15 25.9 L11.3 17.4 L18.6 17.4 Z" fill="#000" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'
    Object.assign(cursor.style, {
      position: 'fixed',
      left: '0px',
      top: '0px',
      width: '22px',
      height: '30px',
      zIndex: '2147483647',
      pointerEvents: 'none',
      transform: 'translate(-100px, -100px)',
      transition: 'scale 120ms ease-out',
      transformOrigin: '2px 2px',
      filter: 'drop-shadow(0 1px 1.5px rgb(0 0 0 / 0.35))',
    })
    document.body.appendChild(cursor)
  }
  const move = (event: MouseEvent) => {
    mount()
    const cursor = document.getElementById(id)
    if (cursor)
      cursor.style.transform = `translate(${event.clientX - 2}px, ${event.clientY - 2}px)`
  }
  const press = (scale: string) => () => {
    const cursor = document.getElementById(id)
    if (cursor) cursor.style.scale = scale
  }
  window.addEventListener('mousemove', move, true)
  window.addEventListener('mousedown', press('0.85'), true)
  window.addEventListener('mouseup', press('1'), true)
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', mount)
  else mount()
}

export async function showCursor(props: { page: Page }): Promise<void> {
  await props.page.addInitScript(installCursor)
  await props.page.evaluate(installCursor)
}
