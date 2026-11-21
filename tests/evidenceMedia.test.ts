import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createServer } from 'vite'

import { recordEvaluation } from '../src/core/evaluation/recordEvaluation/recordEvaluation'
import { agentCenterApiPlugin } from '../src/server/agentCenterApi'
import { createTempRepository } from './helpers/fixtures'

test('serves recorded media within the repository and supports video ranges', async () => {
  const fixture = await createTempRepository()
  const outside = await mkdtemp(join(tmpdir(), 'evidence-outside-'))
  const directory = join(fixture.root, 'artifacts')
  await mkdir(directory)
  await writeFile(join(directory, 'image.png'), 'image-data')
  await writeFile(join(directory, 'video.mp4'), '0123456789')
  await writeFile(join(outside, 'private.png'), 'private')
  await symlink(join(outside, 'private.png'), join(directory, 'escape.png'))
  await recordEvaluation({
    feature: fixture.feature,
    stateFile: fixture.stateFile,
    planVersion: fixture.planVersion,
    evaluationId: 'E-01',
    evaluatedBy: 'test',
    result: 'pass',
    runId: 'RUN-test',
    evidence: [
      {
        id: 'EV-01',
        type: 'screenshot',
        description: 'Image',
        path: 'artifacts/image.png',
      },
      {
        id: 'EV-02',
        type: 'recording',
        description: 'Video',
        path: join(directory, 'video.mp4'),
      },
      {
        id: 'EV-03',
        type: 'screenshot',
        description: 'Outside',
        path: join(outside, 'private.png'),
      },
      {
        id: 'EV-04',
        type: 'screenshot',
        description: 'Symlink',
        path: 'artifacts/escape.png',
      },
      { id: 'EV-05', type: 'log', description: 'Not media', path: 'artifacts/image.png' },
    ],
  })
  const server = await createServer({
    configFile: false,
    root: fixture.root,
    plugins: [agentCenterApiPlugin({ root: fixture.root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  try {
    await server.listen()
    const address = server.httpServer!.address()
    assert.ok(address && typeof address !== 'string')
    const base = `http://127.0.0.1:${address.port}/api/features/${fixture.featureId}/evidence/RUN-test`
    const image = await fetch(`${base}/EV-01`)
    assert.equal(image.status, 200)
    assert.equal(image.headers.get('content-type'), 'image/png')
    assert.equal(await image.text(), 'image-data')
    const video = await fetch(`${base}/EV-02`, { headers: { Range: 'bytes=2-5' } })
    assert.equal(video.status, 206)
    assert.equal(video.headers.get('content-range'), 'bytes 2-5/10')
    assert.equal(await video.text(), '2345')
    assert.equal(
      (await fetch(`${base}/EV-02`, { headers: { Range: 'bytes=20-30' } })).status,
      416,
    )
    for (const id of ['EV-03', 'EV-04', 'EV-05', 'EV-99'])
      assert.equal((await fetch(`${base}/${id}`)).status, 404)
  } finally {
    await server.close()
    await fixture.cleanup()
    await rm(outside, { recursive: true, force: true })
  }
})
