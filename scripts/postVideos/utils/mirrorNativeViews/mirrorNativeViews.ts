import type { ElectronApplication, Page } from '@playwright/test'

type ViewFrame = {
  id: number
  bounds: { x: number; y: number; width: number; height: number }
  image: string
}

/**
 * The Browser panel's pages are native views drawn over the app page, so the
 * page screencast never sees them. While running, this captures each visible
 * child view of the window and paints the image at the view's bounds in an
 * overlay on the page. On screen the native view covers the overlay, so the
 * window looks the same; the screencast records the page as it really showed.
 */
export async function mirrorNativeViews(props: {
  app: ElectronApplication
  page: Page
  /** Time between captures. */
  intervalMs?: number
}): Promise<{ stop: () => Promise<void> }> {
  const url = props.page.url()
  let running = true
  const capture = (): Promise<ViewFrame[]> =>
    props.app.evaluate(async ({ BrowserWindow }, pageUrl) => {
      const window =
        BrowserWindow.getAllWindows().find(
          (candidate) => candidate.webContents.getURL() === pageUrl,
        ) ?? BrowserWindow.getAllWindows()[0]
      if (!window) return []
      const views = window.contentView.children.filter(
        (view) =>
          'webContents' in view &&
          view.getVisible() &&
          view.getBounds().width > 0 &&
          view.getBounds().height > 0,
      ) as Electron.WebContentsView[]
      return Promise.all(
        views.map(async (view) => ({
          id: view.webContents.id,
          bounds: view.getBounds(),
          image: `data:image/jpeg;base64,${(await view.webContents.capturePage())
            .toJPEG(92)
            .toString('base64')}`,
        })),
      )
    }, url)
  const paint = (frames: ViewFrame[]): Promise<void> =>
    props.page.evaluate((views) => {
      let root = document.getElementById('post-video-native-views')
      if (!root) {
        root = document.createElement('div')
        root.id = 'post-video-native-views'
        root.style.cssText =
          'position:fixed;inset:0;pointer-events:none;z-index:2147483646'
        document.body.append(root)
      }
      const seen = new Set<string>()
      for (const view of views) {
        const id = `post-video-native-view-${view.id}`
        seen.add(id)
        let image = document.getElementById(id) as HTMLImageElement | null
        if (!image) {
          image = document.createElement('img')
          image.id = id
          image.style.position = 'absolute'
          root.append(image)
        }
        Object.assign(image.style, {
          left: `${view.bounds.x}px`,
          top: `${view.bounds.y}px`,
          width: `${view.bounds.width}px`,
          height: `${view.bounds.height}px`,
        })
        image.src = view.image
      }
      for (const child of Array.from(root.children))
        if (!seen.has(child.id)) child.remove()
    }, frames)
  const loop = (async () => {
    while (running) {
      const started = Date.now()
      await capture()
        .then(paint)
        .catch(() => undefined)
      await new Promise((resolve) =>
        setTimeout(
          resolve,
          Math.max(0, (props.intervalMs ?? 80) - (Date.now() - started)),
        ),
      )
    }
  })()
  return {
    stop: async () => {
      running = false
      await loop
      await props.page
        .evaluate(() => document.getElementById('post-video-native-views')?.remove())
        .catch(() => undefined)
    },
  }
}
