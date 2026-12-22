# Desktop host

The desktop host is the Electron main process in `desktop/`. It opens the windows, starts each project's server, and serves the IPC channels the preload scripts expose to pages.

## Layout

- `desktop/main.ts` is the composition root. It creates the services, connects them, and registers every route table. It defines no routes and stays under 450 lines; `tests/architecture.test.ts` checks both.
- Each feature is a module under `desktop/<name>/` that owns its behavior and returns its route table, for example `startKeepAwake` → `{ routes }`, `createPhoneAccess` → `{ routes, start }`, `windowControlRoutes(...)`.
- `desktop/appWindows/` keeps the window registry (`windowRegistry`), which maps an IPC event to the window it came from.
- `desktop/ipcRoutes/` is the only code that touches `ipcMain`. `tests/desktopIpcContract.test.ts` fails if anything else does.

## Routes

A route is one channel:

```ts
const route = ipcRouteFor<unknown>()

route({
  channel: 'keepAwake:save-settings',
  mode: 'invoke',
  sender: 'window',
  args: [z.unknown()],
  handle: ({ args: [input] }) => keepAwake.save(input),
})
```

- `mode`: `invoke` answers `ipcRenderer.invoke` and throws when the call is refused. `send` serves `ipcRenderer.send` and ignores a refused call. `sync` answers `ipcRenderer.sendSync`.
- `sender`: which caller may use it. `window` is any Agent Center window, `appFrame` its top frame while open, `pageFrame` its project page (also while it closes), `projectsScreen` the Projects window, and `projectWheel` the Project Wheel overlay. `handle` receives that window as `target`.
- `args`: Zod schemas for the arguments, in order. A call that fails them never reaches `handle`.
- `denied` and `invalid`: the messages an `invoke` caller gets when the sender or an argument is refused. `refused: { value }` makes a refused call resolve to `value` instead.
- Routes that need the full window record use `appRoute` from `desktop/appWindows/appWindow`.

`registerIpcRoutes({ senders, routes })` checks the sender, then the arguments, then runs `handle`. It refuses a channel registered twice and a route whose sender kind the call does not provide. `main.ts` makes one call for the app windows and one for the Project Wheel overlay, which has its own sender.

## Adding a channel

1. Add the route to its module's table. If it is a new module, return the table and add it to the `registerIpcRoutes` call in `main.ts`.
2. Add the method to `desktop/preload.ts` (or `desktop/projectWheel/projectWheelPreload.ts` for the overlay).
3. Add its type to the `agentCenterDesktop` bridge in `src/utils/host/desktopBridgeTypes/desktopBridgeTypes.ts`. Pages read the bridge only through `desktopBridge()` from `src/utils/host/host/host`, which is undefined in a browser, so the same components run on the web (`tests/architecture.test.ts` checks it).
4. Add a Playwright spec under `e2e/` that drives the feature from the UI.

`tests/desktopIpcContract.test.ts` fails when a preload calls a channel without a route of the matching mode.

## Testing

- Unit tests cover route checks in `tests/desktopIpcRoutes.test.ts` and module logic next to each module.
- End-to-end specs launch the real app (`e2e/fixtures/launchApp`). They stub native effects in the main process with `app.evaluate`: global shortcuts, macOS permission prompts, login items, `shell.openExternal`, dialogs and `app.exit`. Anything that reaches the Keychain gets a fake `security` first on `PATH`.
- Test runs (`AGENT_CENTER_TEST=1`) never use the Mac's own Tailscale. `AGENT_CENTER_TEST_TAILSCALE` names a fake CLI and `AGENT_CENTER_TEST_PHONE_GATEWAY_PORT` a free port (`docs/phone-access.md`).
- The e2e global setup builds the host with esbuild and the Project Wheel overlay page with Vite.
