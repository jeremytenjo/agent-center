import { desktopBridge } from '../host/host'

export function nativeFileShareAvailable(): boolean {
  const bridge = desktopBridge()
  return (
    Boolean(bridge?.isMac && bridge.shareFile) ||
    (typeof navigator !== 'undefined' && typeof navigator.share === 'function')
  )
}

export function canShareFile(props: { file: File }): boolean {
  const bridge = desktopBridge()
  if (bridge?.isMac && bridge.shareFile) return true
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    (!navigator.canShare || navigator.canShare({ files: [props.file] }))
  )
}

/** Call the browser API directly from the gesture when the file is ready. */
export async function shareNativeFile(props: { file: File }): Promise<void> {
  const bridge = desktopBridge()
  if (bridge?.isMac && bridge.shareFile) {
    await bridge.shareFile({
      filename: props.file.name,
      bytes: await props.file.arrayBuffer(),
    })
    return
  }
  if (!canShareFile(props))
    throw new Error('Native sharing is unavailable for this file.')
  await navigator.share({ files: [props.file] })
}
