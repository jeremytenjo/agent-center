import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

export async function startAgentCenter(props: {
  root: string
  env?: NodeJS.ProcessEnv
}): Promise<{ url: string; close: () => Promise<void> }> {
  const port = 5174
  const url = `http://127.0.0.1:${port}`
  const startTimeoutMs = 15_000
  const stopTimeoutMs = 5_000
  const integrationDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
  const repositoryRoot = resolve(props.root)

  type AgentCenterHealth = {
    ok: boolean
    root: string
  }

  async function readHealth(): Promise<AgentCenterHealth | null> {
    try {
      const response = await fetch(`${url}/api/health`, {
        signal: AbortSignal.timeout(1_000),
      })
      if (!response.ok) return null
      const body = (await response.json()) as Partial<AgentCenterHealth>
      return body.ok === true && typeof body.root === 'string'
        ? { ok: true, root: body.root }
        : null
    } catch {
      return null
    }
  }

  function listenerPids(): number[] {
    const result = spawnSync('lsof', ['-tiTCP:' + port, '-sTCP:LISTEN'], {
      encoding: 'utf8',
    })
    if (result.error || result.status !== 0) return []
    return result.stdout
      .split(/\s+/)
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0)
  }

  async function waitForExit(waitProps: {
    pid: number
    timeoutMs: number
  }): Promise<boolean> {
    const deadline = Date.now() + waitProps.timeoutMs
    while (Date.now() < deadline) {
      try {
        process.kill(waitProps.pid, 0)
      } catch {
        return true
      }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 100))
    }
    return false
  }

  async function stopExistingAgentCenter(): Promise<void> {
    let health = await readHealth()
    if (!health) {
      const pids = listenerPids()
      if (pids.length === 0) return
      // A previous Vite process may still be booting. Give its health endpoint
      // a moment before treating the port as an unrelated service.
      for (let attempt = 0; attempt < 20 && !health; attempt += 1) {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 150))
        health = await readHealth()
      }
      if (!health) {
        throw new Error(
          `Port ${port} is already in use, but it is not a Agent Center health endpoint. Stop that process or choose another port.`,
        )
      }
    }

    const pids = listenerPids()
    if (pids.length === 0) {
      throw new Error(
        `Agent Center is responding at ${url}, but its process could not be found. Stop it manually and retry.`,
      )
    }

    console.log(`Restarting Agent Center (existing root: ${health.root}) at ${url}...`)
    for (const pid of pids) {
      try {
        process.kill(pid, 'SIGTERM')
      } catch {
        // The process may exit between discovery and signaling.
      }
    }

    const stillRunning: number[] = []
    for (const pid of pids) {
      if (!(await waitForExit({ pid, timeoutMs: stopTimeoutMs }))) stillRunning.push(pid)
    }
    for (const pid of stillRunning) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // The process may have exited after the timeout.
      }
    }

    const deadline = Date.now() + stopTimeoutMs
    while (Date.now() < deadline) {
      if (!(await readHealth())) return
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 100))
    }

    throw new Error(`Agent Center did not stop at ${url}.`)
  }

  async function waitForReady(waitProps: { child: ChildProcess }): Promise<void> {
    const deadline = Date.now() + startTimeoutMs
    while (Date.now() < deadline) {
      if (waitProps.child.exitCode !== null) {
        throw new Error(
          `Agent Center exited before becoming ready (exit code ${waitProps.child.exitCode}).`,
        )
      }
      const health = await readHealth()
      if (health) return
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 150))
    }
    throw new Error(`Agent Center did not become ready at ${url}.`)
  }

  await stopExistingAgentCenter()

  const require = createRequire(resolve(integrationDirectory, 'package.json'))
  let viteCli: string
  try {
    viteCli = resolve(dirname(require.resolve('vite')), '../../bin/vite.js')
  } catch {
    throw new Error(
      'Agent Center dependencies are missing. Run `npm --prefix integrations/agent-center install` and retry.',
    )
  }

  const child = spawn(
    process.execPath,
    [viteCli, '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    {
      cwd: integrationDirectory,
      env: { ...process.env, ...props.env, AC_ROOT: repositoryRoot },
      stdio: 'inherit',
    },
  )

  let closing = false
  child.once('error', (error) => {
    if (!closing) console.error('Agent Center failed to start:', error)
  })
  child.once('exit', (code, signal) => {
    if (!closing && code !== 0 && code !== 143 && signal !== 'SIGTERM') {
      console.error(
        `Agent Center stopped unexpectedly (${signal ? `signal ${signal}` : `exit ${code}`}).`,
      )
    }
  })

  try {
    await waitForReady({ child })
  } catch (error) {
    closing = true
    child.kill('SIGTERM')
    throw error
  }

  console.log(`Agent Center is running at ${url}`)

  let closePromise: Promise<void> | null = null
  return {
    url,
    close: () => {
      if (!closePromise) {
        closePromise = (async () => {
          closing = true
          if (child.exitCode !== null) return
          child.kill('SIGTERM')
          const exited = await waitForExit({
            pid: child.pid ?? 0,
            timeoutMs: stopTimeoutMs,
          })
          if (!exited) child.kill('SIGKILL')
        })()
      }
      return closePromise
    },
  }
}
