import { z } from 'zod'

/** The event of either kind of IPC call; routes read only what both share. */
export type IpcEvent = Electron.IpcMainInvokeEvent | Electron.IpcMainEvent

/**
 * Which window may call a route:
 * - `window`: any Agent Center window.
 * - `appFrame`: a window's own project page, while the window is not closing.
 * - `pageFrame`: a window's own project page, also while the window closes, so
 *   what the page saves on its way out still lands.
 * - `projectsScreen`: the Projects window.
 */
export type IpcSender = 'window' | 'appFrame' | 'pageFrame' | 'projectsScreen'

/** Finds the window an event comes from, for each kind of sender. */
export type IpcSenders<Target> = Record<
  IpcSender,
  (event: IpcEvent) => Target | undefined
>

type ArgSchemas = [] | [z.ZodType, ...z.ZodType[]]

type ParsedArgs<Args extends ArgSchemas> = {
  [Index in keyof Args]: Args[Index] extends z.ZodType ? z.output<Args[Index]> : never
}

/**
 * One IPC channel the main process serves. `registerIpcRoutes` checks the
 * sender and the arguments before `handle` runs, so handlers only do the work.
 */
export type IpcRoute<Target, Args extends ArgSchemas = ArgSchemas> = {
  channel: string
  /**
   * `invoke` answers `ipcRenderer.invoke` and throws on a refused call; `send`
   * serves `ipcRenderer.send` and ignores a refused call.
   */
  mode: 'invoke' | 'send'
  sender: IpcSender
  /** What an `invoke` caller is told when its window may not call the route. */
  denied?: string
  /** Schemas for the arguments, in order. Arguments past them are ignored. */
  args?: Args
  /** What an `invoke` caller is told when an argument fails. Defaults to `denied`. */
  invalid?: string
  /** A refused `invoke` call resolves to `value` instead of throwing. */
  refused?: { value: unknown }
  handle: (props: { target: Target; args: ParsedArgs<Args>; event: IpcEvent }) => unknown
}

/**
 * Returns a route builder for one kind of window, so each route's handler
 * gets its parsed argument types from its own `args`.
 */
export function ipcRouteFor<Target>() {
  return <const Args extends ArgSchemas = []>(
    route: IpcRoute<Target, Args>,
  ): IpcRoute<Target> => route as unknown as IpcRoute<Target>
}

export const DEFAULT_DENIED = 'Invalid sender'

/** Checks one call against its route: the sender first, then the arguments. */
export function acceptIpcCall<Target>(props: {
  route: IpcRoute<Target>
  senders: IpcSenders<Target>
  event: IpcEvent
  args: unknown[]
}): { target: Target; args: unknown[] } | { refused: string } {
  const { route } = props
  const denied = route.denied ?? DEFAULT_DENIED
  const target = props.senders[route.sender](props.event)
  if (!target) return { refused: denied }
  const items = route.args ?? []
  const schema = items.length
    ? z.tuple(items as [z.ZodType, ...z.ZodType[]], z.unknown())
    : z.array(z.unknown())
  const parsed = schema.safeParse(props.args)
  if (!parsed.success) return { refused: route.invalid ?? denied }
  return { target, args: parsed.data }
}
