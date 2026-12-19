import { ipcMain } from 'electron'
import { acceptIpcCall, type IpcEvent, type IpcRoute, type IpcSenders } from './ipcRoute'

/** Channels any call has registered, so a channel never gets two handlers. */
const registered = new Set<string>()

/**
 * Serves every route on `ipcMain`. This is the only place that calls
 * `ipcMain`: each call passes its route's sender check and argument schemas
 * before the handler runs.
 */
export function registerIpcRoutes<Target>(props: {
  senders: IpcSenders<Target>
  routes: IpcRoute<Target>[]
}): { channels: string[] } {
  for (const route of props.routes) {
    if (registered.has(route.channel))
      throw new Error(`Two IPC routes serve ${route.channel}.`)
    if (!props.senders[route.sender])
      throw new Error(`No ${route.sender} sender serves ${route.channel}.`)
    registered.add(route.channel)
    const accept = (event: IpcEvent, args: unknown[]) =>
      acceptIpcCall({ route, senders: props.senders, event, args })
    const run = (call: { target: Target; args: unknown[] }, event: IpcEvent) =>
      route.handle({ target: call.target, args: call.args as never, event })
    if (route.mode === 'invoke')
      ipcMain.handle(route.channel, (event, ...args) => {
        const call = accept(event, args)
        if (!('refused' in call)) return run(call, event)
        if (route.refused) return route.refused.value
        throw new Error(call.refused)
      })
    else if (route.mode === 'sync')
      ipcMain.on(route.channel, (event, ...args) => {
        const call = accept(event, args)
        // A sync caller waits for a value, so a refused call still answers.
        event.returnValue = 'refused' in call ? route.refused?.value : run(call, event)
      })
    else
      ipcMain.on(route.channel, (event, ...args) => {
        const call = accept(event, args)
        if (!('refused' in call)) run(call, event)
      })
  }
  return { channels: props.routes.map((route) => route.channel) }
}
