import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'

/** The HTTPS port `tailscale serve` uses for the phone app, leaving 443 to the person. */
export const PHONE_HTTPS_PORT = 8443

const candidates = [
  '/usr/local/bin/tailscale',
  '/opt/homebrew/bin/tailscale',
  '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
]

export type TailscaleState = {
  state: 'missing' | 'stopped' | 'running' | 'error'
  url?: string
  message?: string
}

/**
 * Tests never reach the Mac's own Tailscale: they use the fake CLI that
 * `AGENT_CENTER_TEST_TAILSCALE` names, or none.
 */
function findBinary(): { binary: string | null } {
  if (process.env.AGENT_CENTER_TEST === '1')
    return { binary: process.env.AGENT_CENTER_TEST_TAILSCALE || null }
  return { binary: candidates.find((candidate) => existsSync(candidate)) ?? null }
}

function run(props: {
  binary: string
  args: string[]
  timeoutMs: number
}): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      props.binary,
      props.args,
      { timeout: props.timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) reject(Object.assign(error, { stdout, stderr }))
        else resolve({ stdout, stderr })
      },
    )
  })
}

/** The last line of a CLI failure that says something, such as the admin console link. */
const failureMessage = (error: unknown): string => {
  const detail = error as { stdout?: string; stderr?: string; message?: string }
  const text = `${detail.stderr ?? ''}\n${detail.stdout ?? ''}`
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('Warning: client version'))
  return text.slice(-3).join(' ') || detail.message || 'Tailscale did not answer.'
}

/** Whether Tailscale runs on this Mac, and the phone app's HTTPS address when it does. */
export async function readTailscale(): Promise<TailscaleState> {
  const { binary } = findBinary()
  if (!binary) return { state: 'missing', message: 'Install Tailscale on this Mac.' }
  try {
    const { stdout } = await run({ binary, args: ['status', '--json'], timeoutMs: 5000 })
    const status = JSON.parse(stdout) as {
      BackendState?: string
      Self?: { DNSName?: string }
    }
    if (status.BackendState !== 'Running')
      return {
        state: 'stopped',
        message: 'Tailscale is not connected. Open Tailscale and connect.',
      }
    const name = status.Self?.DNSName?.replace(/\.$/, '')
    if (!name)
      return {
        state: 'error',
        message: 'Turn on MagicDNS in the Tailscale admin console.',
      }
    return { state: 'running', url: `https://${name}:${PHONE_HTTPS_PORT}` }
  } catch (error) {
    // `status --json` exits non-zero while Tailscale is stopped.
    const message = failureMessage(error)
    return /stopped|not running|logged out/i.test(message)
      ? {
          state: 'stopped',
          message: 'Tailscale is not connected. Open Tailscale and connect.',
        }
      : { state: 'error', message }
  }
}

/** Puts `tailscale serve` (HTTPS with the tailnet's certificate) in front of the gateway. */
export async function serveGateway(props: { port: number }): Promise<{ error?: string }> {
  const { binary } = findBinary()
  if (!binary) return { error: 'Install Tailscale on this Mac.' }
  try {
    await run({
      binary,
      args: [
        'serve',
        '--bg',
        '--yes',
        `--https=${PHONE_HTTPS_PORT}`,
        `http://127.0.0.1:${props.port}`,
      ],
      timeoutMs: 20_000,
    })
    return {}
  } catch (error) {
    return { error: failureMessage(error) }
  }
}

/** Removes only the phone app's HTTPS port from `tailscale serve`. */
export async function stopServingGateway(): Promise<void> {
  const { binary } = findBinary()
  if (!binary) return
  await run({
    binary,
    args: ['serve', `--https=${PHONE_HTTPS_PORT}`, 'off'],
    timeoutMs: 10_000,
  }).catch(() => undefined)
}
