/**
 * Lets a caller wait for the next Chrome DevTools Protocol event of one
 * method, such as `Page.fileChooserOpened`. `onMessage` is the debugger's
 * `message` listener; a waiter that sees no event resolves with undefined.
 */
export function createEventWaiters() {
  const waiters = new Set<{
    method: string
    resolve: (params: Record<string, unknown> | undefined) => void
  }>()
  const onMessage = (...args: never[]): void => {
    const method = args[1] as unknown as string
    const params = (args[2] ?? {}) as unknown as Record<string, unknown>
    waiters.forEach((waiter) => {
      if (waiter.method !== method) return
      waiters.delete(waiter)
      waiter.resolve(params)
    })
  }
  const waitFor = (props: {
    method: string
    timeoutMs: number
  }): Promise<Record<string, unknown> | undefined> =>
    new Promise((resolve) => {
      const waiter = {
        method: props.method,
        resolve: (params: Record<string, unknown> | undefined) => {
          clearTimeout(timer)
          resolve(params)
        },
      }
      const timer = setTimeout(() => {
        waiters.delete(waiter)
        resolve(undefined)
      }, props.timeoutMs)
      waiters.add(waiter)
    })
  return { onMessage, waitFor }
}
