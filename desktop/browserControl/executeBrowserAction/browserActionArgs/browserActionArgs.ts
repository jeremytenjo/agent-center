import type { MouseButton } from '../utils/dispatchInput/dispatchInput'
import type { BrowserControlWebContents } from '../../browserControlTypes'
import type { TabDebugger } from '../../createTabDebugger/createTabDebugger'
import { resolveBackendNodeId } from '../utils/resolveElement/resolveElement'
import {
  buildAccessibilitySnapshot,
  type AXNode,
} from '../../buildAccessibilitySnapshot/buildAccessibilitySnapshot'

export const DEFAULT_SNAPSHOT_CHARS = 24_000

export const MAX_FORM_FIELDS = 50

export function readString(props: { value: unknown }): string | undefined {
  return typeof props.value === 'string' && props.value.trim()
    ? props.value.trim()
    : undefined
}

export function readNumber(props: { value: unknown }): number | undefined {
  const value = Number(props.value)
  return props.value !== undefined &&
    props.value !== null &&
    props.value !== '' &&
    Number.isFinite(value)
    ? Math.round(value)
    : undefined
}

export function readButton(props: { value: unknown }): MouseButton {
  return props.value === 'right' || props.value === 'middle' ? props.value : 'left'
}

export function readWebUrl(props: { value: unknown }): string {
  const raw = readString({ value: props.value })
  if (!raw) throw new Error('url is required.')
  const parsed = new URL(raw)
  if (!['http:', 'https:'].includes(parsed.protocol))
    throw new Error('Only http:// and https:// URLs are allowed.')
  return parsed.href
}

export function waitForLoad(props: {
  webContents: BrowserControlWebContents
  timeoutMs: number
}): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      props.webContents.off('did-finish-load', done)
      props.webContents.off('did-fail-load', done)
      resolve()
    }
    const timer = setTimeout(done, props.timeoutMs)
    props.webContents.once('did-finish-load', done)
    props.webContents.once('did-fail-load', done)
  })
}

export function readPngSize(props: { png: Buffer }): { width: number; height: number } {
  if (props.png.length < 24 || props.png.toString('ascii', 12, 16) !== 'IHDR')
    return { width: 0, height: 0 }
  return { width: props.png.readUInt32BE(16), height: props.png.readUInt32BE(20) }
}

export async function readElement(props: {
  tab: TabDebugger
  payload: Record<string, unknown>
}): Promise<{ backendNodeId: number; label: string }> {
  return resolveBackendNodeId({
    tab: props.tab,
    ...(readString({ value: props.payload.ref })
      ? { ref: readString({ value: props.payload.ref }) }
      : {}),
    ...(readString({ value: props.payload.selector })
      ? { selector: readString({ value: props.payload.selector }) }
      : {}),
  })
}

export async function readSnapshotLines(props: {
  tab: TabDebugger
}): Promise<{ lines: string[] }> {
  const tree = await props.tab.send({ method: 'Accessibility.getFullAXTree', params: {} })
  return buildAccessibilitySnapshot({ nodes: (tree.nodes ?? []) as AXNode[] })
}
