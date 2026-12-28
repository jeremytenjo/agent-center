/**
 * The `NODE_ENV` the desktop host started a project server with, empty when
 * it had none. Vite sets `NODE_ENV` in its own process before it loads the
 * config (`production` for `vite preview`), and every agent, terminal and dev
 * server the project server starts inherits it from there. Under
 * `NODE_ENV=production`, `npm install` skips devDependencies and test runners
 * load production builds (React without `act`).
 */
export const HOST_NODE_ENV_KEY = 'AGENT_CENTER_HOST_NODE_ENV'

/** What the host adds to a project server's environment. */
export function hostNodeEnvMarker(props: { env: NodeJS.ProcessEnv }): {
  marker: Record<string, string>
} {
  return { marker: { [HOST_NODE_ENV_KEY]: props.env.NODE_ENV ?? '' } }
}

/**
 * Puts the host's `NODE_ENV` back once Vite has resolved its config, so the
 * processes the server starts see what the person's environment had. Does
 * nothing for a server the host did not start (`npm run dev`).
 */
export function restoreHostNodeEnv(props: { env: NodeJS.ProcessEnv }): {
  restored: boolean
} {
  const host = props.env[HOST_NODE_ENV_KEY]
  if (host === undefined) return { restored: false }
  if (host) props.env.NODE_ENV = host
  else delete props.env.NODE_ENV
  return { restored: true }
}
