import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

import { createTempRepository } from './helpers/fixtures'

// The desktop host passes this secret to the server; the module reads it once on import.
const hostToken = 'test-host-token-recipes-0123456789'
process.env.AGENT_CENTER_PUBLISHING_HOST_TOKEN = hostToken
const { agentCenterApiPlugin } = await import('../src/server/agentCenterApi')

type ApiResult = { status: number; body: any }

const call = async (props: {
  url: string
  method?: string
  body?: unknown
  headers?: Record<string, string>
}): Promise<ApiResult> => {
  const response = await fetch(props.url, {
    method: props.method ?? (props.body === undefined ? 'GET' : 'POST'),
    headers: { 'Content-Type': 'application/json', ...props.headers },
    ...(props.body === undefined ? {} : { body: JSON.stringify(props.body) }),
  })
  return { status: response.status, body: await response.json() }
}

async function withServer(props: { root: string; run: (base: string) => Promise<void> }) {
  const server = await createServer({
    configFile: false,
    root: props.root,
    plugins: [agentCenterApiPlugin({ root: props.root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string') throw new Error('No port.')
  try {
    await props.run(`http://127.0.0.1:${address.port}`)
  } finally {
    await server.close()
  }
}

test('recipes API lists built-ins, switches a habit on and off, and guards scheduled runs', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const list = await call({ url: `${base}/api/recipes` })
        assert.equal(list.status, 200)
        const habit = list.body.recipes.find(
          (recipe: { id: string }) => recipe.id === 'show-a-few-options',
        )
        assert.equal(habit.state, 'add')
        assert.equal(habit.kind, 'habit')

        const stale = await call({
          url: `${base}/api/recipes/show-a-few-options/add`,
          body: { name: habit.name, habit: 'different words' },
        })
        assert.equal(stale.status, 400)

        const added = await call({
          url: `${base}/api/recipes/show-a-few-options/add`,
          body: { name: habit.name, habit: habit.habit },
        })
        assert.equal(added.status, 200)
        assert.deepEqual(added.body, {})

        const detail = await call({ url: `${base}/api/recipes/show-a-few-options` })
        assert.equal(detail.body.recipe.state, 'on')

        const off = await call({
          url: `${base}/api/recipes/show-a-few-options/on`,
          body: { on: false },
        })
        assert.equal(off.status, 200)
        const after = await call({ url: `${base}/api/recipes/show-a-few-options` })
        assert.equal(after.body.recipe.state, 'off')

        const run = await call({
          url: `${base}/api/recipes/show-a-few-options/run`,
          body: {},
        })
        assert.equal(run.status, 400)
        assert.match(run.body.error.message, /habit has no runs/)

        const missing = await call({ url: `${base}/api/recipes/no-such-recipe` })
        assert.equal(missing.status, 404)

        const refused = await call({
          url: `${base}/api/recipes/scheduled-runs`,
          body: {},
        })
        assert.ok(refused.status >= 400)
        const fired = await call({
          url: `${base}/api/recipes/scheduled-runs`,
          body: {},
          headers: { 'x-agent-center-host': hostToken },
        })
        assert.equal(fired.status, 200)
        assert.deepEqual(fired.body, { runs: [] })

        const removed = await call({
          url: `${base}/api/recipes/show-a-few-options`,
          method: 'DELETE',
          body: {},
        })
        assert.equal(removed.status, 200)
        const gone = await call({ url: `${base}/api/recipes/show-a-few-options` })
        assert.equal(gone.body.recipe.state, 'add')
      },
    })
  } finally {
    await fixture.cleanup()
  }
})
