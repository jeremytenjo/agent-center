import { ipcMain } from 'electron'
import { acceptIpcCall, type IpcRoute, type IpcSenders } from './ipcRoute'

/**
 * Serves every route on `ipcMain`. Each call passes the route's sender check
 * and argument schemas before its handler runs; a channel may have one route.
 */
export function registerIpcRoutes<Target>(props: {
  senders: IpcSenders<Target>
  routes: IpcRoute<Target>[]
}): { channels: string[] } {
  const channels = new Set<string>()
  for (const route of props.routes) {
    if (channels.has(route.channel))
      throw new Error(`Two IPC routes serve ${route.channel}.`)
    channels.add(route.channel)
    const accept = (
      event: Parameters<typeof acceptIpcCall>[0]['event'],
      args: unknown[],
    ) => acceptIpcCall({ route, senders: props.senders, event, args })
    if (route.mode === 'invoke')
      ipcMain.handle(route.channel, (event, ...args) => {
        const call = accept(event, args)
        if ('refused' in call) {
          if (route.refused) return route.refused.value
          throw new Error(call.refused)
        }
        return route.handle({ target: call.target, args: call.args as never, event })
      })
    else
      ipcMain.on(route.channel, (event, ...args) => {
        const call = accept(event, args)
        if ('refused' in call) return
        route.handle({ target: call.target, args: call.args as never, event })
      })
  }
  return { channels: [...channels] }
}
