import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { debugActionRequestSchema, debugSectionSchema } from '../src/schemas/debug.schema'
import {
  isPhoneApiRequestAllowed,
  isPersonalPhoneApiRequestAllowed,
} from '../src/modules/phoneAccess/core'
import {
  listRegisteredDebugServers,
  registerDebugServer,
} from '../src/core/runtime/debugServerRegistry/debugServerRegistry'
import { processTreeUsage } from '../src/server/debug/readProcessUsage/readProcessUsage'

test('paired phones can use only the named diagnostic sections and actions', () => {
  const id = randomUUID()
  for (const allowed of [isPhoneApiRequestAllowed, isPersonalPhoneApiRequestAllowed]) {
    debugSectionSchema.options.forEach((section) => {
      assert.equal(
        allowed({ method: 'GET', pathname: `/api/debug/${section}` }).allowed,
        true,
      )
      assert.equal(
        allowed({ method: 'GET', pathname: `/api/debug/project/${id}/${section}` })
          .allowed,
        true,
      )
      assert.equal(
        allowed({ method: 'POST', pathname: `/api/debug/${section}` }).allowed,
        false,
      )
    })
    assert.equal(
      allowed({ method: 'POST', pathname: `/api/debug/project/${id}/action` }).allowed,
      true,
    )
    assert.equal(
      allowed({ method: 'GET', pathname: '/api/debug/projects' }).allowed,
      true,
    )
    assert.equal(
      allowed({ method: 'GET', pathname: '/api/debug/identity' }).allowed,
      false,
    )
    assert.equal(
      allowed({ method: 'POST', pathname: `/api/debug/project/${id}/files` }).allowed,
      false,
    )
    assert.equal(
      allowed({ method: 'DELETE', pathname: '/api/debug/action' }).allowed,
      false,
    )
  }
  assert.equal(
    debugActionRequestSchema.safeParse({ action: 'shell', id: 'anything' }).success,
    false,
  )
  assert.equal(
    debugActionRequestSchema.safeParse({ action: 'stop-agent', id: 'a', root: '/tmp' })
      .success,
    false,
  )
})

test('the debug inventory admits only running host-registered projects and removes them on exit', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ac-debug-'))
  const registry = join(directory, 'registry')
  const project = join(directory, 'project')
  const other = join(directory, 'other')
  const projectsFile = join(directory, 'projects.json')
  const previous = {
    registry: process.env.AGENT_CENTER_DEBUG_REGISTRY_DIRECTORY,
    projects: process.env.AGENT_CENTER_PROJECTS_FILE,
  }
  try {
    await mkdir(join(project, '.git'), { recursive: true })
    await mkdir(join(other, '.git'), { recursive: true })
    await writeFile(
      projectsFile,
      JSON.stringify({ projects: [{ name: 'Project', path: project }] }),
    )
    process.env.AGENT_CENTER_DEBUG_REGISTRY_DIRECTORY = registry
    process.env.AGENT_CENTER_PROJECTS_FILE = projectsFile
    const registered = {
      id: randomUUID(),
      root: project,
      pid: process.pid,
      port: 50123,
      startedAt: new Date().toISOString(),
      isHome: false,
    }
    const { unregister } = registerDebugServer({
      directory: registry,
      server: registered,
    })
    registerDebugServer({
      directory: registry,
      server: { ...registered, id: randomUUID(), root: other, port: 50124 },
    })
    const { servers } = await listRegisteredDebugServers()
    assert.deepEqual(servers, [{ ...registered, name: 'Project' }])
    unregister()
    assert.deepEqual((await listRegisteredDebugServers()).servers, [])
  } finally {
    if (previous.registry === undefined)
      delete process.env.AGENT_CENTER_DEBUG_REGISTRY_DIRECTORY
    else process.env.AGENT_CENTER_DEBUG_REGISTRY_DIRECTORY = previous.registry
    if (previous.projects === undefined) delete process.env.AGENT_CENTER_PROJECTS_FILE
    else process.env.AGENT_CENTER_PROJECTS_FILE = previous.projects
    await rm(directory, { recursive: true, force: true })
  }
})

test('terminal process metrics include only the owned process and its descendants', () => {
  const process = (pid: number, parent: number, cpu: number, memory: number) => ({
    pid,
    parent,
    cpu,
    memory,
    elapsed: '00:01',
  })
  const processes = new Map(
    [
      process(10, 1, 2, 100),
      process(11, 10, 4, 200),
      process(12, 11, 6, 300),
      process(13, 1, 100, 1000),
    ].map((item) => [item.pid, item]),
  )
  assert.deepEqual(processTreeUsage({ pid: 10, processes }), { cpu: 12, memory: 600 })
  assert.equal(processTreeUsage({ pid: 99, processes }), null)
})
