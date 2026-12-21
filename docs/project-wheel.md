# Project Wheel

The Project Wheel is a radial project switcher you can open from any app. Hold the shortcut (**Shift+Space** by default), hover a project and click it. Agent Center then brings that project's window forward. Only Agent Center registers the shortcut: Preview leaves it alone, so the wheel always opens items in Agent Center, and Settings → Project Wheel in Preview says so.

## Using it

- **Hover, then click.** The wheel opens centered on the pointer, on the display under it. The wedge you point at is highlighted in its project's colour, and pointing past the ring still counts. Nothing opens until you click.
- **Let go to close.** Releasing the shortcut's modifier closes the wheel without opening anything. A shortcut with no modifier has nothing to hold, so its wheel stays open until you click or press Escape.
- **More projects opens another wheel.** Hovering **More projects** opens a second wheel beside the first, in the direction that wedge points, with the projects that did not fit. If there are still more, its own **More projects** opens a third, and so on. Every wheel you open stays open until the wheel closes, so you can go back to an earlier wheel and pick from it. The wheel under the pointer is the one you are choosing from; outside every wheel, the newest one takes the pointer's direction. Near a screen edge a new wheel turns to the nearest direction that keeps it clear of the open wheels. Clicking **More projects** still opens the Projects screen.
- **Keyboard.** The arrow keys or Tab move the highlight through every open wheel in turn, and reaching **More projects** opens the next wheel; Enter opens the highlighted project, and 1–8 open a position in the newest wheel directly.
- **Global pages.** The four floating buttons above the first wheel open Email, Personal Assistant, Browser or Settings in the shared Agent Center window. Press E, A, B or S for the same actions.
- **Press the shortcut again** while it is open to move to the next wedge, like ⌘ Tab.
- **Escape**, a click outside the wheel or switching to another app closes it without opening anything.

Projects keep their positions between activations. The wheel uses the project list's order, with pinned projects first. Running agents and recent use never reorder it. It shows up to eight positions. With more than eight projects, the last position becomes **More projects**, which opens the next wheel on hover (see above). Each extra wheel holds up to seven projects plus its own **More projects**, or eight when they are the last ones. The **Add project** buttons stay on the first wheel's hub.

Each project shows its logo, or the standard folder icon when it has none, and a status dot:

| Dot   | Meaning                                         |
| ----- | ----------------------------------------------- |
| Green | One or more agents are running.                 |
| Amber | A merge review is waiting in the project inbox. |
| Grey  | No agents are running.                          |

The hub shows the selected project's name and how many agents it is running. Only the selected wedge takes a colour, a gradient of the colour in the project's logo.

## Settings

**Settings → Project Wheel** turns the wheel on or off and changes the shortcut. Click **Change shortcut** and press the new combination. Any key works, with or without modifiers. A key on its own is taken from every app while the wheel is on. If another app already holds the shortcut, the page says so and the wheel stays off until you choose another one.

The settings are saved with Agent Center's other app-wide settings in `<userData>/global-settings/Agent Center/.agent-center/project-wheel.json`. Agent Center and Agent Center Preview share them. A global shortcut belongs to one app at a time, though, so with both running, the build that registered it first keeps it. The other build's settings page reports the shortcut as already in use.

## Keeping it available

The wheel needs Agent Center running, so two things keep it running:

- **⌘Q keeps it in the menu bar.** On macOS, ⌘Q (and **Quit** in the app or File menu) closes every window and stops their project servers, but Agent Center keeps running in the menu bar without a Dock icon, and the wheel keeps working. Picking a project opens its window again. **Quit** in the menu bar menu, logging out and restarting the Mac quit for real.
- **Open at login.** On by default. **Settings → Project Wheel → Open at login** writes a launch agent, `~/Library/LaunchAgents/com.agent-center.open-at-login.plist`, that runs `desktop/start.ts --hidden` from the checkout at login. Agent Center then starts from its snapshot as `npm run desktop` would, but opens no window: only the menu bar icon and the wheel. The file records the Node binary and `PATH` that started Agent Center, and Agent Center rewrites it on each start, so a moved checkout or a new Node version is picked up the next time you start it with `npm run desktop`. Turning the setting off deletes the file. A file at that path that Agent Center did not write is left alone and reported. Open at login is macOS only, and needs Agent Center started with `npm run desktop` at least once after this change, since that is what tells it how to start itself. Its output goes to `<userData>/logs/open-at-login.log`.

## How switching works

Selecting a project uses the same window actions as the rest of Agent Center:

- **Open project:** its window is restored if minimized, and Agent Center is activated with that window in front. macOS moves you to the window's Space. The window is never moved to your current Space.
- **Closed project:** it opens through the normal project launch. A second activation while it is still opening joins that launch rather than opening another window.

Going to another Space depends on the macOS setting **System Settings → Desktop & Dock → When switching to an application, switch to a Space with open windows for the application**, which is on by default. With it off, macOS may activate Agent Center without leaving the current Space. Agent Center uses no private macOS APIs to force the switch.

## Architecture

| Concern                                                        | Where                                                                                    |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Geometry, selection, ordering, colours, shortcuts, interaction | `src/modules/projectWheel/core` (pure functions, tested in `tests/projectWheel.test.ts`) |
| Extra wheels: pages, placement, selection across wheels        | `src/modules/projectWheel/core/wheelStack` (tested in `tests/projectWheelStack.test.ts`) |
| Wheel, overlay page and settings section                       | `src/modules/projectWheel/ui`                                                            |
| Shortcut, overlay window, activation, state                    | `desktop/projectWheel/` (tested in `tests/projectWheelHost.test.ts`)                     |
| Wiring into the host's windows and inbox                       | `desktop/main.ts` (`createProjectWheel`)                                                 |

- **Overlay window.** It is a frameless, transparent window that is created once and kept hidden between activations. Opening it only moves it, sends the state and shows it. On macOS it is a panel window: it can take keyboard focus without activating Agent Center, joins every Space, floats above full-screen apps (`screen-saver` level, `visibleOnFullScreen`) and stays out of the Dock and Mission Control. Its page is built by `vite build --mode project-wheel` into `desktop/.build/project-wheel/` and loaded from a file. Its own preload (`projectWheelPreload`) exposes only open, state, cycle and close events, plus activate and dismiss. The host accepts those two only from the overlay's own page.
- **Detecting release.** Electron's `globalShortcut` reports only the key press. The wheel needs no native keyboard hook: because the panel takes keyboard focus without activating Agent Center, its page sees the modifier's `keyup` and the modifier flags on pointer events. A pointer event that shows the modifiers already up closes the wheel too, so a missed `keyup` only delays the close until the pointer moves. A project opens only on a click, Enter or a number key.
- **State.** Projects come from the project registry, window state from the open project windows, running agents from the agent runtime journals that the updater already reads (`runningAgentCount`), and attention from the notification inbox. The host caches logos for a minute. The overlay samples each logo's colour once per run and keeps it. While the wheel is open, it watches the projects' runtime journal folders and inbox changes, so its dots stay current without polling.

## Limitations

- Releasing the modifier is seen through the overlay's own keyboard focus. If macOS does not give the panel focus, the wheel closes on the next pointer move instead, and clicks still work.
- Moving to another Space follows the macOS setting described above.
- Whether the wheel appears over a full-screen app is up to macOS. Some full-screen apps and system overlays may still cover it.
- Projects have no configured accent colour yet. The colour always comes from the logo, or the neutral icon tone.
