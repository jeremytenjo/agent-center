import path from 'node:path'

/**
 * The two local builds. `dev` (Agent Center Preview) runs live from the working
 * checkout and is the one Agent Center is coded against; `everyday` (Agent
 * Center) runs from a host snapshot of main and is used for everything else. Both share the
 * user's data (database, projects, settings) and can run side by side.
 */
export type AgentCenterBuild = 'dev' | 'everyday'

/** Set by `desktop/start.ts` so the app knows which build it is. */
export const buildVariable = 'AGENT_CENTER_BUILD'

export function resolveBuild(props: {
  env?: NodeJS.ProcessEnv
  /** The code the app runs from. */
  home: string
  /** The shared user data folder; its `host/` folder holds the snapshots. */
  userData: string
}): { build: AgentCenterBuild } {
  const configured = (props.env ?? process.env)[buildVariable]
  if (configured === 'dev' || configured === 'everyday') return { build: configured }
  const relative = path.relative(path.join(props.userData, 'host'), props.home)
  const inSnapshot =
    relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
  return { build: inSnapshot ? 'everyday' : 'dev' }
}

/** What tells the builds apart: name, bundle id, icon, and Electron's own state folder. */
export function buildIdentity(props: { build: AgentCenterBuild; home: string }): {
  appName: string
  bundleId: string
  iconPath: string
  iconComposerPath: string
} {
  const dev = props.build === 'dev'
  const icon = dev ? 'agent-center-dev-app-icon' : 'agent-center-app-icon'
  return {
    appName: dev ? 'Agent Center Preview' : 'Agent Center',
    bundleId: 'com.github.jeremytenjo.agent-center' + (dev ? '.dev' : ''),
    iconPath: path.join(props.home, 'public', icon + '.png'),
    iconComposerPath: path.join(props.home, 'public', icon + '.icon'),
  }
}

/**
 * Where a build keeps Electron's own state: its single-instance lock, browser
 * sessions, window layouts and the windows to reopen after a restart. Agent
 * Center keeps the folder it always had; Agent Center Preview gets one inside
 * it, so both can run at once while sharing the rest of the user data.
 */
export function buildStateDirectory(props: {
  build: AgentCenterBuild
  userData: string
}): { directory: string } {
  return {
    directory:
      props.build === 'dev' ? path.join(props.userData, 'builds', 'dev') : props.userData,
  }
}

/**
 * Whether this build takes the Project Wheel's global shortcut. Only Agent
 * Center does, so the wheel always opens items there and never in Preview.
 * Test runs launch the checkout and keep the wheel so they can drive it.
 */
export function ownsProjectWheel(props: {
  build: AgentCenterBuild
  env?: NodeJS.ProcessEnv
}): boolean {
  return (
    props.build === 'everyday' || (props.env ?? process.env).AGENT_CENTER_TEST === '1'
  )
}
