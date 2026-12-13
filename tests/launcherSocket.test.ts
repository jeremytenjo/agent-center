import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createLauncherSocket } from '../desktop/launcherSocket/launcherSocket'

function sendRequest(props: {
  socketPath: string
  payload: string
}): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(props.socketPath)
    let buffer = ''
    socket.setEncoding('utf8')
    socket.on('error', reject)
    socket.on('connect', () => socket.write(`${props.payload}\n`))
    socket.on('data', (chunk: string) => {
      buffer += chunk
      const newline = buffer.indexOf('\n')
      if (newline < 0) return
      socket.destroy()
      resolve(JSON.parse(buffer.slice(0, newline)) as { ok: boolean; error?: string })
    })
  })
}

test('launcher socket opens the projects window or a requested project and cleans up', async () => {
  const userData = await mkdtemp(path.join(tmpdir(), 'ac-sock-'))
  const actions: string[] = []
  const launcher = createLauncherSocket({
    userData,
    openProjects: async () => {
      actions.push('projects')
    },
    openProject: async ({ directory }) => {
      if (directory === '/missing') throw new Error('Project is not registered.')
      actions.push(`project:${directory}`)
    },
  })
  try {
    const { path: socketPath } = await launcher.start()
    assert.equal(existsSync(socketPath), true)

    const home = await sendRequest({ socketPath, payload: '{}' })
    assert.deepEqual(home, { ok: true })

    const project = await sendRequest({
      socketPath,
      payload: JSON.stringify({ project: '/tmp/demo' }),
    })
    assert.deepEqual(project, { ok: true })

    const failed = await sendRequest({
      socketPath,
      payload: JSON.stringify({ project: '/missing' }),
    })
    assert.deepEqual(failed, { ok: false, error: 'Project is not registered.' })

    assert.deepEqual(actions, ['projects', 'project:/tmp/demo'])

    await launcher.close()
    assert.equal(existsSync(socketPath), false)
  } finally {
    await launcher.close()
    await rm(userData, { recursive: true, force: true })
  }
})
