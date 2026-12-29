import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { featureLocalStatePaths } from '../src/core/repositories/stateRepository/featureStateFiles/featureStateFiles'
import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import {
  loadContent,
  mutateContent,
} from '../src/modules/content/core/content/contentIndex/contentIndex'
import { convertProjectSettings } from '../src/server/convertProjectSettings/convertProjectSettings'
import { createTempRepository } from './helpers/fixtures'

const at = '2026-01-01T00:00:00.000Z'
const later = () => new Date(Date.now() + 86_400_000).toISOString()

test("a project's legacy .agent-center settings convert to their tracked and personal homes", async (t) => {
  const fixture = await createTempRepository()
  const settings = await mkdtemp(join(tmpdir(), 'agent-center-global-settings-'))
  const previous = process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
  process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = settings
  t.after(async () => {
    if (previous === undefined) delete process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
    else process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = previous
    await rm(settings, { recursive: true, force: true })
    await fixture.cleanup()
  })
  const { root, featureId } = fixture
  const legacy = join(root, '.agent-center')
  await mkdir(legacy, { recursive: true })

  // Feature state as older builds kept it, inside the feature's own `.agent-center/`.
  const featureLegacy = join(root, 'features', featureId, '.agent-center')
  await mkdir(featureLegacy, { recursive: true })
  await rename(fixture.stateFile, join(featureLegacy, 'state.json'))

  await writeFile(
    join(legacy, 'merge-reviews.json'),
    JSON.stringify({
      schemaVersion: 1,
      reviews: [
        {
          id: 'review-1',
          featureId,
          featureTitle: 'Sample',
          targetBranch: 'main',
          planVersion: 'v1',
          revisionKey: 'r1',
          revisions: [{ taskId: 'T-01', revision: 'a'.repeat(40) }],
          agentId: 'agent-1',
          notificationId: 'n1',
          status: 'awaiting-approval',
          summary: 'Ready',
          createdAt: at,
          updatedAt: at,
        },
      ],
    }),
  )
  await writeFile(
    join(legacy, 'agent-types.json'),
    JSON.stringify({
      schemaVersion: 1,
      types: [
        {
          id: 'release-notes',
          name: 'Release notes',
          description: 'Writes release notes.',
          systemPrompt: 'Write release notes.',
          defaultModelId: 'deepseek-flash',
          defaultEffort: 'medium',
          builtIn: false,
          requiresFeature: false,
          createdAt: at,
          updatedAt: at,
        },
      ],
    }),
  )
  await writeFile(
    join(legacy, 'keyboard-shortcuts.json'),
    JSON.stringify({ shortcuts: {} }),
  )

  // A portfolio send this Mac queued before schedules were committed with posts.
  const { project } = await resolveActivityProject({ root })
  const created = await mutateContent({
    project,
    request: {
      action: 'create',
      category: 'posts',
      fields: { title: 'Faster builds', status: 'approved', type: 'article' },
      body: 'Builds are twice as fast.\n',
    },
  })
  assert.ok('entry' in created && created.entry)
  const scheduledAt = later()
  const data = projectDataDirectory({ root })
  await mkdir(data, { recursive: true })
  await writeFile(
    join(data, 'portfolio-schedule.json'),
    JSON.stringify({
      schemaVersion: 1,
      items: [
        {
          id: randomUUID(),
          contentId: created.entry.id,
          accountId: randomUUID(),
          scheduledAt,
          authorizedAt: at,
          status: 'scheduled',
        },
      ],
    }),
  )

  assert.deepEqual(await convertProjectSettings({ root }), { failed: [] })

  const featureDirectory = join(root, 'features', featureId)
  const state = JSON.parse(await readFile(join(featureDirectory, 'state.json'), 'utf8'))
  assert.equal(state.featureId, featureId)
  assert.ok(state.plan.approvals.length > 0)
  await assert.rejects(readdir(featureLegacy), { code: 'ENOENT' })
  // Agent records stay on this Mac.
  assert.equal(
    featureLocalStatePaths({
      stateFile: join(featureDirectory, 'state.json'),
      featureId,
    }).localFile.startsWith(data),
    true,
  )

  const reviews = JSON.parse(
    await readFile(join(featureDirectory, 'merge-reviews.json'), 'utf8'),
  )
  assert.deepEqual(
    reviews.reviews.map((review: { id: string }) => review.id),
    ['review-1'],
  )
  // The notification id is derived, never committed.
  assert.equal('notificationId' in reviews.reviews[0], false)

  assert.match(
    await readFile(join(root, 'agent-types', 'release-notes.md'), 'utf8'),
    /^---\nname: Release notes\n[\s\S]*Write release notes\.\n$/,
  )
  assert.equal(
    await readFile(join(settings, '.agent-center', 'keyboard-shortcuts.json'), 'utf8'),
    JSON.stringify({ shortcuts: {} }),
  )

  const { entry } = await loadContent({ project, id: created.entry.id })
  assert.deepEqual(
    entry.metadata.schedule.map((send) => [
      send.destination,
      Date.parse(send.scheduledAt),
    ]),
    [['portfolio', Date.parse(scheduledAt)]],
  )

  // Nothing is left, so the legacy folder is gone; converting again changes nothing.
  await assert.rejects(readdir(legacy), { code: 'ENOENT' })
  assert.deepEqual(await convertProjectSettings({ root }), { failed: [] })
  assert.equal(
    (await loadContent({ project, id: created.entry.id })).entry.metadata.schedule.length,
    1,
  )
})

test('convertProjectSettings cancels stale portfolio schedules for already-published posts instead of re-adding schedule front matter', async (t) => {
  const fixture = await createTempRepository()
  t.after(() => fixture.cleanup())
  const { root } = fixture
  const { project } = await resolveActivityProject({ root })
  const created = await mutateContent({
    project,
    request: {
      action: 'create',
      category: 'posts',
      fields: {
        title: 'Already live',
        status: 'published',
        type: 'article',
        publications: [
          {
            destination: 'portfolio',
            status: 'published',
            publishedAt: at,
            url: 'https://example.com/build-log/already-live',
            verification: 'verified',
          },
        ],
      },
      body: 'Already published.\n',
    },
  })
  assert.ok('entry' in created && created.entry)
  const data = projectDataDirectory({ root })
  await mkdir(data, { recursive: true })
  const scheduleFile = join(data, 'portfolio-schedule.json')
  await writeFile(
    scheduleFile,
    JSON.stringify({
      schemaVersion: 1,
      items: [
        {
          id: randomUUID(),
          contentId: created.entry.id,
          accountId: randomUUID(),
          scheduledAt: later(),
          authorizedAt: at,
          status: 'scheduled',
        },
      ],
    }),
  )

  assert.deepEqual(await convertProjectSettings({ root }), { failed: [] })

  const { entry } = await loadContent({ project, id: created.entry.id })
  assert.deepEqual(entry.metadata.schedule, [])
  const stored = JSON.parse(await readFile(scheduleFile, 'utf8')) as {
    items: { status: string }[]
  }
  assert.deepEqual(
    stored.items.map((item) => item.status),
    ['cancelled'],
  )
})
