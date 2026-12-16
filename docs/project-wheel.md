# Project Wheel

The Project Wheel is a radial project switcher you can open from any app. Hold the shortcut (**Shift+Space** by default), move the pointer toward a project and release. Agent Center then brings that project's window forward.

## Using it

- **Hold, point, release.** The wheel opens centered on the pointer, on the display under it. The wedge you point at is highlighted, and releasing the shortcut's modifier opens it. Pointing past the ring still counts, so a quick flick works.
- **Center to cancel or browse.** Releasing while the pointer is in the hub opens nothing and leaves the wheel open. A quick tap of the shortcut does the same. You can then click a wedge, use the arrow keys or Tab and press Enter, or press 1–8.
- **Press the shortcut again** while it is open to move to the next wedge, like ⌘ Tab.
- **Escape**, a click outside the wheel or switching to another app closes it without opening anything.

Projects keep their positions between activations. The wheel uses the project list's order, with pinned projects first. Running agents and recent use never reorder it. It shows up to eight positions. When there is room, the last one is **New project**, which opens the Projects screen with the new project dialog. With more than eight projects, the last position becomes **More projects**, which opens the Projects screen.

Each project shows its logo, or the standard folder icon when it has none, and a status dot:

| Dot   | Meaning                                         |
| ----- | ----------------------------------------------- |
| Green | One or more agents are running.                 |
| Amber | A merge review is waiting in the project inbox. |
| Grey  | No agents are running.                          |

The hub shows the selected project's name and how many agents it is running. Only the selected wedge takes a colour, a gradient of the colour in the project's logo.

## Settings

**Settings → Project Wheel** turns the wheel on or off and changes the shortcut. Click **Change shortcut** and press the new combination. Any key works, with or without modifiers. A key on its own is taken from every app while the wheel is on, and with no modifier to hold, the wheel opens for clicking or the arrow keys and Enter. If another app already holds the shortcut, the page says so and the wheel stays off until you choose another one.

The settings are saved with Agent Center's other app-wide settings in `<userData>/global-settings/Agent Center/.agent-center/project-wheel.json`. Agent Center and Agent Center Preview share them. A global shortcut belongs to one app at a time, though, so with both running, the build that registered it first keeps it. The other build's settings page reports the shortcut as already in use.

## How switching works

Selecting a project uses the same window actions as the rest of Agent Center:

- **Open project:** its window is restored if minimized, and Agent Center is activated with that window in front. macOS moves you to the window's Space. The window is never moved to your current Space.
- **Closed project:** it opens through the normal project launch. A second activation while it is still opening joins that launch rather than opening another window.

Going to another Space depends on the macOS setting **System Settings → Desktop & Dock → When switching to an application, switch to a Space with open windows for the application**, which is on by default. With it off, macOS may activate Agent Center without leaving the current Space. Agent Center uses no private macOS APIs to force the switch.

## Architecture

| Concern                                                        | Where                                                                                    |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Geometry, selection, ordering, colours, shortcuts, interaction | `src/modules/projectWheel/core` (pure functions, tested in `tests/projectWheel.test.ts`) |
| Wheel, overlay page and settings section                       | `src/modules/projectWheel/ui`                                                            |
| Shortcut, overlay window, activation, state                    | `desktop/projectWheel/` (tested in `tests/projectWheelHost.test.ts`)                     |
| Wiring into the host's windows and inbox                       | `desktop/main.ts` (`createProjectWheel`)                                                 |

- **Overlay window.** It is a frameless, transparent window that is created once and kept hidden between activations. Opening it only moves it, sends the state and shows it. On macOS it is a panel window: it can take keyboard focus without activating Agent Center, joins every Space, floats above full-screen apps (`screen-saver` level, `visibleOnFullScreen`) and stays out of the Dock and Mission Control. Its page is built by `vite build --mode project-wheel` into `desktop/.build/project-wheel/` and loaded from a file. Its own preload (`projectWheelPreload`) exposes only open, state, cycle and close events, plus activate and dismiss. The host accepts those two only from the overlay's own page.
- **Detecting release.** Electron's `globalShortcut` reports only the key press. The wheel needs no native keyboard hook. Because the panel takes keyboard focus, its page sees the modifier's `keyup` and the modifier flags on pointer events. If the first input shows the modifiers already up, the shortcut was only tapped and the wheel stays open in click mode. A release is never missed silently.
- **State.** Projects come from the project registry, window state from the open project windows, running agents from the agent runtime journals that the updater already reads (`runningAgentCount`), and attention from the notification inbox. The host caches logos for a minute. The overlay samples each logo's colour once per run and keeps it. While the wheel is open, it watches the projects' runtime journal folders and inbox changes, so its dots stay current without polling.

## Limitations

- Releasing the modifier is detected through the overlay's own keyboard focus. If macOS does not give the panel focus, the wheel still opens, but it stays in click mode.
- Moving to another Space follows the macOS setting described above.
- Whether the wheel appears over a full-screen app is up to macOS. Some full-screen apps and system overlays may still cover it.
- Projects have no configured accent colour yet. The colour always comes from the logo, or the neutral icon tone.
