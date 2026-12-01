import { parseElementRef } from '../../../buildAccessibilitySnapshot/buildAccessibilitySnapshot'
import type { TabDebugger } from '../../../createTabDebugger/createTabDebugger'

function staleError(props: { error: unknown; label: string }): Error {
  const message = props.error instanceof Error ? props.error.message : String(props.error)
  if (/no node|could not find node|node with given id|not found/i.test(message))
    return new Error(
      `${props.label} is no longer on the page. Take a new browser_snapshot and use a current ref.`,
    )
  return props.error instanceof Error ? props.error : new Error(message)
}

/** The backend DOM node an agent named, by snapshot ref or CSS selector. */
export async function resolveBackendNodeId(props: {
  tab: TabDebugger
  ref?: string
  selector?: string
}): Promise<{ backendNodeId: number; label: string }> {
  if (props.ref)
    return {
      backendNodeId: parseElementRef({ ref: props.ref }).backendNodeId,
      label: `Ref ${props.ref}`,
    }
  if (!props.selector) throw new Error('Provide an element ref from browser_snapshot.')
  const evaluated = await props.tab.send({
    method: 'Runtime.evaluate',
    params: { expression: `document.querySelector(${JSON.stringify(props.selector)})` },
  })
  const object = (evaluated.result ?? {}) as { objectId?: string; subtype?: string }
  if (!object.objectId || object.subtype === 'null')
    throw new Error(`No element matches the selector: ${props.selector}`)
  try {
    const described = await props.tab.send({
      method: 'DOM.describeNode',
      params: { objectId: object.objectId },
    })
    const node = (described.node ?? {}) as { backendNodeId?: number }
    if (typeof node.backendNodeId !== 'number')
      throw new Error(`No element matches the selector: ${props.selector}`)
    return { backendNodeId: node.backendNodeId, label: `Selector ${props.selector}` }
  } finally {
    void props.tab
      .send({ method: 'Runtime.releaseObject', params: { objectId: object.objectId } })
      .catch(() => undefined)
  }
}

/** Scrolls the node into view and returns the center of its first visible box, in viewport CSS pixels. */
export async function resolveElementPoint(props: {
  tab: TabDebugger
  backendNodeId: number
  label: string
}): Promise<{ x: number; y: number }> {
  try {
    await props.tab
      .send({
        method: 'DOM.scrollIntoViewIfNeeded',
        params: { backendNodeId: props.backendNodeId },
      })
      .catch(() => undefined)
    const result = await props.tab.send({
      method: 'DOM.getContentQuads',
      params: { backendNodeId: props.backendNodeId },
    })
    const quads = (result.quads ?? []) as number[][]
    const quad = quads.find((item) => {
      const xs = [item[0], item[2], item[4], item[6]]
      const ys = [item[1], item[3], item[5], item[7]]
      return (
        Math.max(...xs) - Math.min(...xs) > 0 && Math.max(...ys) - Math.min(...ys) > 0
      )
    })
    if (!quad) throw new Error(`${props.label} is not visible on the page.`)
    return {
      x: Math.round((quad[0] + quad[2] + quad[4] + quad[6]) / 4),
      y: Math.round((quad[1] + quad[3] + quad[5] + quad[7]) / 4),
    }
  } catch (error) {
    throw staleError({ error, label: props.label })
  }
}

/** Runs `functionDeclaration` with the node as `this` and returns its JSON value. */
export async function callOnNode(props: {
  tab: TabDebugger
  backendNodeId: number
  label: string
  functionDeclaration: string
  args?: unknown[]
}): Promise<unknown> {
  let objectId: string | undefined
  try {
    const resolved = await props.tab.send({
      method: 'DOM.resolveNode',
      params: { backendNodeId: props.backendNodeId },
    })
    objectId = ((resolved.object ?? {}) as { objectId?: string }).objectId
  } catch (error) {
    throw staleError({ error, label: props.label })
  }
  if (!objectId) throw new Error(`${props.label} is no longer on the page.`)
  try {
    const called = await props.tab.send({
      method: 'Runtime.callFunctionOn',
      params: {
        objectId,
        functionDeclaration: props.functionDeclaration,
        arguments: (props.args ?? []).map((value) => ({ value })),
        returnByValue: true,
        awaitPromise: true,
        userGesture: true,
      },
    })
    const exception = called.exceptionDetails as
      | { text?: string; exception?: { description?: string } }
      | undefined
    if (exception)
      throw new Error(
        exception.exception?.description ?? exception.text ?? 'The page threw an error.',
      )
    return ((called.result ?? {}) as { value?: unknown }).value
  } finally {
    void props.tab
      .send({ method: 'Runtime.releaseObject', params: { objectId } })
      .catch(() => undefined)
  }
}
