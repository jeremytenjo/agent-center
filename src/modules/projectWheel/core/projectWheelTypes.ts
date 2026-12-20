/** A registered project as the Project Wheel shows it, derived from host state. */
export type ProjectWheelProject = {
  /** The project's directory, which is also its id in the project registry. */
  id: string
  name: string
  /** A data URL of the project's logo, when it has one. */
  logo?: string
  windowState: 'closed' | 'open' | 'minimized'
  runningAgents: number
  /** A merge review is waiting for the person. */
  needsAttention: boolean
}

export type ProjectWheelSnapshot = { projects: ProjectWheelProject[] }

/** The host action behind the wheel's Add project button. */
export const ADD_PROJECT_ITEM_ID = 'new-project'
/** The host action behind the wheel's Add existing project button. */
export const ADD_EXISTING_PROJECT_ITEM_ID = 'add-existing-project'

/** The floating global destinations use fixed ids on the overlay bridge. */
export const WHEEL_GLOBAL_ACTIONS = [
  { id: 'open-email', page: 'email', label: 'Email', key: 'KeyE' },
  {
    id: 'open-assistant',
    page: 'personal-assistant',
    label: 'Personal Assistant',
    key: 'KeyA',
  },
  { id: 'open-browser', page: 'browser', label: 'Browser', key: 'KeyB' },
  { id: 'open-settings', page: 'settings', label: 'Settings', key: 'KeyS' },
] as const

export type WheelGlobalPage = 'projects' | (typeof WHEEL_GLOBAL_ACTIONS)[number]['page']

/** What the wheel asked the Projects page to start. */
export type ProjectRequest = 'create' | 'add-existing'

export type WheelItem =
  | { kind: 'project'; id: string; project: ProjectWheelProject }
  | { kind: 'more-projects'; id: 'more-projects'; hidden: number }

/** A modifier the person holds while the wheel is open; releasing one closes it. */
export type HoldModifier = 'meta' | 'control' | 'alt' | 'shift'

export type Point = { x: number; y: number }

/** What the host sends each time the wheel opens. */
export type ProjectWheelOpening = {
  snapshot: ProjectWheelSnapshot
  /** The cursor, relative to the overlay window. */
  cursor: Point
  /** The overlay window's size: the display it opened on. */
  size: { width: number; height: number }
  holdModifiers: HoldModifier[]
}
