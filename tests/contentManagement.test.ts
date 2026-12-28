import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { runCli } from '../src/cli/runCli/runCli'
import { permanentlyDeleteActivityContext } from '../src/core/activity/activityQueue/activityQueue'
import { classifyGitPaths } from '../src/core/activity/gitActivity/readGitRepository/readGitRepository'
import {
  resolveActivityProject,
  reassociateActivityProject,
  type ActivityProject,
} from '../src/core/activity/projectActivity/projectActivity'
import { contentEvidence } from '../src/modules/content/core/content/contentEvidence/contentEvidence'
import {
  loadContent,
  mutateContent,
  queryContentIndex,
  reconcileContent,
} from '../src/modules/content/core/content/contentIndex/contentIndex'
import { contentRequest } from '../src/modules/content/core/content/contentRequest/contentRequest'
import type { ContentMutation } from '../src/modules/content/core/content/contentRepository/contentRepository'
import { replaceContentFile } from '../src/modules/content/core/content/contentRepository/utils/contentFiles'
import {
  getDatabase,
  closeDatabase,
} from '../src/core/database/databaseConnection/databaseConnection'
import { readFeatureHistory } from '../src/core/history/readFeatureHistory/readFeatureHistory'
import { loadFeatureBundle } from '../src/core/features/loadFeatureBundle/loadFeatureBundle'
import { createKnowledgeContext } from '../src/core/knowledge/manageKnowledgeContext/manageKnowledgeContext'
import { refreshKnowledge } from '../src/core/knowledge/refreshKnowledge/refreshKnowledge'
import { inspectTaskScope } from '../src/core/tasks/inspectTaskScope/inspectTaskScope'
import { createTempRepository, FIXED_TIME, writeProjectConfig } from './helpers/fixtures'

function git(props: { root: string; args: string[] }) {
  return execFileSync('git', ['-C', props.root, ...props.args], {
    encoding: 'utf8',
  }).trim()
}

async function projectFixture(props: { t: TestContext }) {
  const root = await mkdtemp(join(tmpdir(), 'agent-content-'))
  props.t.after(() => rm(root, { recursive: true, force: true }))
  git({ root, args: ['init', '-q'] })
  return { root, ...(await resolveActivityProject({ root })) }
}

async function saveContent(props: {
  project: ActivityProject
  request: Exclude<ContentMutation, { action: 'remove' }>
  attachment?: Buffer
}) {
  const result = await mutateContent(props)
  assert.ok('entry' in result && result.entry.token)
  return { entry: { ...result.entry, token: result.entry.token } }
}

async function create(props: {
  project: ActivityProject
  featureId?: string
  title?: string
}) {
  const result = await saveContent({
    project: props.project,
    request: {
      action: 'create',
      category: 'posts',
      featureId: props.featureId,
      fields: {
        title: props.title ?? 'Manual article',
        type: 'technical-article',
        tags: ['editing'],
      },
      body: '\nInitial paragraph.\n',
    },
  })
  assert.ok(result.entry?.token)
  return { ...result.entry, token: result.entry.token }
}

const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')

test('manual and CLI content in projects without feature definitions reconcile incrementally', async (t) => {
  const { root, project } = await projectFixture({ t })
  const manual = join(root, 'content/posts/editor-folder')
  await mkdir(manual, { recursive: true })
  const document = join(manual, 'index.md')
  await writeFile(
    document,
    `---\nschemaVersion: 1\nid: manual-editorial\ntitle: Manually authored\ntype: reflection\ncreatedAt: ${FIXED_TIME}\nupdatedAt: ${FIXED_TIME}\ntags: [editing]\n---\nA manual draft.\n`,
  )
  assert.equal((await reconcileContent({ project })).processed, 1)
  assert.equal((await reconcileContent({ project })).skipped, 1)
  closeDatabase({})
  assert.equal((await reconcileContent({ project })).skipped, 1)
  assert.equal(
    (await loadContent({ project, id: 'manual-editorial' })).entry.body,
    'A manual draft.\n',
  )
  assert.equal(
    queryContentIndex({ projects: [project], filters: { tag: 'editing' } }).entries
      .length,
    1,
  )
  const result = await runCli({
    cwd: root,
    argv: ['content', 'create', '--title', 'CLI post', '--type', 'discovery', '--json'],
  })
  assert.equal(result.exitCode, 0, result.stderr)
  const { entry } = JSON.parse(result.stdout)
  assert.equal(entry.metadata.title, 'CLI post')
  assert.match(entry.path, /^content\/posts\/[^/]+$/)
  assert.match(
    await readFile(join(root, entry.path, 'index.md'), 'utf8'),
    /title: CLI post/,
  )
  await rename(manual, join(root, 'content/posts/renamed-in-editor'))
  assert.equal((await reconcileContent({ project })).removed, 1)
  assert.match(
    (await loadContent({ project, id: 'manual-editorial' })).entry.path,
    /renamed-in-editor/,
  )
  await writeFile(
    join(root, 'content/posts/renamed-in-editor/index.md'),
    '---\nschemaVersion: 2\n---\n',
  )
  assert.equal((await reconcileContent({ project })).processed, 1)
  assert.match(
    queryContentIndex({ projects: [project] }).entries.find((item) => !item.id)!
      .diagnostics[0]!.message,
    /schemaVersion/,
  )
  assert.equal((await reconcileContent({ project, rebuild: true })).processed, 2)
  await rm(join(root, 'content/posts/renamed-in-editor'), { recursive: true })
  assert.equal((await reconcileContent({ project })).removed, 1)
})

test('editorial evidence, destination state, archive and optimistic concurrent writes', async (t) => {
  const { root, project } = await projectFixture({ t })
  const post = await create({ project })
  // A person can mark a post published without a destination record.
  const confirmed = await mutateContent({
    project,
    request: {
      action: 'update',
      id: post.id,
      expected: post.token,
      fields: { status: 'published' },
    },
  })
  assert.ok('entry' in confirmed)
  assert.equal(confirmed.entry.metadata.status, 'published')
  const request = {
    action: 'update' as const,
    id: post.id,
    expected: confirmed.entry.token!,
  }
  const raced = await Promise.allSettled([
    mutateContent({
      project,
      request: { ...request, fields: { status: 'approved', description: 'Added' } },
    }),
    mutateContent({ project, request: { ...request, body: 'Concurrent writer' } }),
  ])
  assert.equal(raced.filter((outcome) => outcome.status === 'fulfilled').length, 1)
  const fresh = (await loadContent({ project, id: post.id })).entry
  assert.deepEqual(fresh.metadata.tags, ['editing'])
  const archived = await saveContent({
    project,
    request: { action: 'archive', id: post.id, expected: fresh.token! },
  })
  assert.equal(archived.entry?.path, post.path)
  assert.equal(archived.entry?.metadata.status, 'archived')
  const restored = await saveContent({
    project,
    request: { action: 'restore', id: post.id, expected: archived.entry!.token! },
  })
  assert.equal(restored.entry?.metadata.status, 'draft')
  const published = await saveContent({
    project,
    request: {
      action: 'update',
      id: post.id,
      expected: restored.entry!.token!,
      fields: {
        status: 'published',
        description: null,
        publications: [
          {
            destination: 'Blog',
            status: 'published',
            publishedAt: FIXED_TIME,
            url: 'https://example.com/post',
          },
          { destination: 'Newsletter', status: 'draft' },
        ],
      },
    },
  })
  assert.equal(published.entry?.metadata.description, undefined)
  assert.equal(published.entry?.metadata.publications[1]?.status, 'draft')
  // The list carries publication times so the calendar can place the post.
  await reconcileContent({ project })
  const listed = queryContentIndex({ projects: [project] }).entries.find(
    (item) => item.id === post.id,
  )
  assert.deepEqual(
    [...(listed?.publications ?? [])].sort((a, b) =>
      a.destination.localeCompare(b.destination),
    ),
    [
      { destination: 'Blog', status: 'published', publishedAt: FIXED_TIME },
      { destination: 'Newsletter', status: 'draft' },
    ],
  )
  // Changelog content was removed; only posts can be created.
  await assert.rejects(
    mutateContent({
      project,
      request: {
        action: 'create',
        category: 'changelog' as never,
        fields: { title: 'Merged', type: 'milestone' },
      },
    }),
    /category/,
  )
  const file = join(root, post.path, 'index.md')
  const original = await readFile(file, 'utf8')
  assert.throws(
    () =>
      replaceContentFile({
        path: file,
        bytes: 'Discarded',
        check: () => {
          throw new Error('conflict')
        },
      }),
    /conflict/,
  )
  assert.equal(await readFile(file, 'utf8'), original)
  assert.deepEqual(await readdir(join(root, post.path)), ['index.md'])
  await writeFile(file, original + '\nExternal edit.\n')
  await assert.rejects(
    mutateContent({
      project,
      request: { ...request, expected: published.entry!.token! },
    }),
    /changed since/,
  )
})

test('media manage relative paths, reject unsafe inputs and diagnose large or missing assets', async (t) => {
  const { root, project } = await projectFixture({ t })
  const post = await create({ project })
  const { id, token } = post
  await assert.rejects(
    mutateContent({
      project,
      request: { action: 'attach', id, expected: token, name: '../escape.png' },
      attachment: png,
    }),
  )
  await assert.rejects(
    mutateContent({
      project,
      request: { action: 'attach', id, expected: token, name: 'fig.png' },
      attachment: Buffer.from('spoofed'),
    }),
    /signature/,
  )
  const next = await saveContent({
    project,
    request: { action: 'attach', id, expected: token, name: 'figure one.png' },
    attachment: png,
  })
  const linked = await saveContent({
    project,
    request: {
      action: 'update',
      id,
      expected: next.entry!.token!,
      body: '![preview][figure]\n\n[figure]: ./figure%20one.png "Before"\n',
      fields: { media: [{ path: 'figure one.png', alt: 'Before' }] },
    },
  })
  const renamed = await saveContent({
    project,
    request: {
      action: 'rename-media',
      id,
      expected: linked.entry!.token!,
      name: 'figure one.png',
      to: 'figure two.png',
    },
  })
  assert.match(renamed.entry!.body, /figure%20two\.png/)
  assert.equal(renamed.entry!.metadata.media[0]?.path, 'figure two.png')
  await assert.rejects(
    mutateContent({
      project,
      request: {
        action: 'remove-media',
        id,
        expected: renamed.entry!.token!,
        name: 'figure two.png',
        confirm: true,
      },
    }),
    /would be missing/,
  )
  const edited = await saveContent({
    project,
    request: {
      action: 'update',
      id,
      expected: renamed.entry!.token!,
      body: '\nNo preview.\n',
    },
  })
  const removed = await saveContent({
    project,
    request: {
      action: 'remove-media',
      id,
      expected: edited.entry!.token!,
      name: 'figure two.png',
      confirm: true,
    },
  })
  assert.deepEqual(removed.entry!.media, [])
  const dir = join(root, post.path)
  await symlink(join(root, '.git/config'), join(dir, 'unsafe.png'))
  await writeFile(join(dir, 'large.mp4'), Buffer.alloc(0))
  await truncate(join(dir, 'large.mp4'), 21 * 1024 * 1024)
  await writeFile(join(root, '.gitattributes'), '*.mp4 filter=lfs\n')
  await writeFile(
    join(dir, 'index.md'),
    (await readFile(join(dir, 'index.md'), 'utf8')) + '\n![Missing](missing.png)\n',
  )
  git({ root, args: ['config', '--local', 'agentcenter.repositoryVisibility', 'public'] })
  const result = await contentRequest({ root, request: { operation: 'load', id } })
  assert.ok('entry' in result && result.entry)
  const messages = result.entry.diagnostics.map((item) => item.message).join('\n')
  assert.match(messages, /missing\.png/)
  assert.match(messages, /regular media file/)
  assert.match(messages, /existing Git LFS filter/)
  assert.match(messages, /marked public/)
})

test('custom feature ownership includes archived features and preserves implementation state', async (t) => {
  const fixture = await createTempRepository()
  t.after(fixture.cleanup)
  const { root, featureId } = fixture
  git({ root, args: ['init', '-q'] })
  await rename(join(root, 'features'), join(root, 'plans'))
  await writeProjectConfig({
    root,
    source: 'export default { features: { path: "plans" } }',
  })
  const stateFile = join(root, 'plans', featureId, '.agent-center/state.json')
  const state = JSON.parse(await readFile(stateFile, 'utf8'))
  state.archive = {
    archivedAt: FIXED_TIME,
    events: [{ at: FIXED_TIME, actor: 'Human', action: 'archived', reason: 'Merged' }],
  }
  await writeFile(stateFile, JSON.stringify(state))
  const baseline = await loadFeatureBundle({ root, featureId })
  const { project } = await resolveActivityProject({ root })
  const post = await create({ project, featureId })
  assert.match(post.path, /^plans\/sample-feature\/content\/posts\//)
  const moved = await saveContent({
    project,
    request: {
      action: 'reassociate',
      id: post.id,
      expected: post.token,
      featureId: null,
    },
  })
  assert.equal(moved.entry?.id, post.id)
  assert.deepEqual(moved.entry?.metadata, post.metadata)
  const renamed = await saveContent({
    project,
    request: {
      action: 'rename',
      id: post.id,
      expected: moved.entry!.token!,
      slug: 'renamed',
    },
  })
  const back = await saveContent({
    project,
    request: {
      action: 'reassociate',
      id: post.id,
      expected: renamed.entry!.token!,
      featureId,
    },
  })
  assert.equal(back.entry?.path, 'plans/sample-feature/content/posts/renamed')
  assert.equal(
    queryContentIndex({ projects: [project], filters: { featureId } }).entries.length,
    1,
  )
  const after = await loadFeatureBundle({ root, featureId })
  assert.deepEqual(after.state, baseline.state)
  assert.equal(after.planVersion, baseline.planVersion)
  assert.equal(
    classifyGitPaths({
      paths: [back.entry!.path + '/demo.mp4'],
      featuresPath: 'plans',
      complete: true,
    }).classification,
    'content',
  )
  assert.equal(
    classifyGitPaths({
      paths: [post.path + '/index.md', 'src/main.ts'],
      featuresPath: 'plans',
      complete: true,
    }).classification,
    'mixed',
  )
  git({
    root,
    args: [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.org',
      'commit',
      '--allow-empty',
      '-qm',
      'Base',
    ],
  })
  const scope = inspectTaskScope({
    root,
    featuresPath: 'plans',
    featureId,
    files: [{ path: 'src/main.ts', operation: 'create', imports: [] }],
  })
  assert.ok(scope.checked)
  assert.ok(!scope.changedFiles.includes(back.entry!.path + '/index.md'))
  git({ root, args: ['add', '--', back.entry!.path] })
  git({
    root,
    args: [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.org',
      'commit',
      '-qm',
      'Editorial only',
    ],
  })
  assert.deepEqual((await readFeatureHistory({ root, featureId })).commits, [])
})

test('registry aggregation isolates projects and reports deleted knowledge sources', async (t) => {
  const one = await projectFixture({ t })
  const two = await projectFixture({ t })
  const legacyId = '9'.repeat(64)
  getDatabase({ repositoryRoot: two.root })
    .database.prepare('INSERT INTO activity_projects (id, repository_root) VALUES (?, ?)')
    .run(legacyId, 'activity:' + legacyId)
  const { project: legacyProject } = await reassociateActivityProject({
    root: two.root,
    projectId: legacyId,
  })
  const home = await mkdtemp(join(tmpdir(), 'agent-content-profile-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const before = process.env.AGENT_CENTER_USER_DATA
  process.env.AGENT_CENTER_USER_DATA = home
  t.after(() => {
    if (before === undefined) delete process.env.AGENT_CENTER_USER_DATA
    else process.env.AGENT_CENTER_USER_DATA = before
  })
  await writeFile(
    join(home, 'projects.json'),
    JSON.stringify({ projects: [{ name: 'Two', path: two.root }] }),
  )
  const post = await create({ project: one.project })
  const other = await create({ project: legacyProject, title: 'Other project' })
  const catalog = await contentRequest({
    root: one.root,
    request: { operation: 'list', all: true },
  })
  assert.ok('entries' in catalog)
  assert.deepEqual(
    new Set(catalog.entries.map((item) => item.projectId)),
    new Set([one.project.projectId, legacyId]),
  )
  const selected = await contentRequest({
    root: one.root,
    request: { operation: 'load', id: other.id, projectId: legacyId },
  })
  assert.ok('entry' in selected && selected.entry?.id === other.id)
  await assert.rejects(loadContent({ project: one.project, id: other.id }), /not found/)
  const { context } = await createKnowledgeContext({
    project: one.project,
    title: 'Evidence source',
  })
  await refreshKnowledge({ project: one.project, contextId: context.id })
  await saveContent({
    project: one.project,
    request: {
      action: 'update',
      id: post.id,
      expected: post.token,
      fields: {
        contexts: [context.id],
        knowledgeRecords: ['1'.repeat(64)],
        conversations: [{ id: 'deleted-source' }],
      },
    },
  })
  await permanentlyDeleteActivityContext({
    root: one.root,
    conversationId: 'deleted-source',
  })
  const { evidence } = await contentEvidence({ project: one.project, id: post.id })
  assert.equal(evidence.contexts[0]?.id, context.id)
  assert.ok(evidence.unavailable.some((item) => item.reason === 'missing-or-invalidated'))
  assert.ok(evidence.unavailable.some((item) => item.reason === 'permanently-deleted'))
  const { database } = getDatabase({ repositoryRoot: one.root })
  assert.equal(
    database
      .prepare(
        "SELECT count(*) AS n FROM pragma_table_info('content_entries') WHERE name = 'body'",
      )
      .get()?.n,
    0,
  )
})

test('Git checkout changes reconcile without rewriting the working tree', async (t) => {
  const { root, project } = await projectFixture({ t })
  const post = await create({ project })
  const commit = (message: string) => {
    git({ root, args: ['add', '--', post.path] })
    git({
      root,
      args: [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.org',
        'commit',
        '-qm',
        message,
      ],
    })
    return git({ root, args: ['rev-parse', 'HEAD'] })
  }
  const first = commit('First draft')
  await saveContent({
    project,
    request: {
      action: 'update',
      id: post.id,
      expected: post.token,
      body: 'Second draft.\n',
    },
  })
  const second = commit('Second draft')
  git({ root, args: ['checkout', '--quiet', '--detach', first] })
  assert.equal((await reconcileContent({ project })).processed, 1)
  assert.equal((await loadContent({ project, id: post.id })).entry.body, post.body)
  git({ root, args: ['checkout', '--quiet', '--detach', second] })
  assert.equal(
    (await loadContent({ project, id: post.id })).entry.body,
    'Second draft.\n',
  )
  assert.equal(git({ root, args: ['status', '--porcelain'] }), '')
})

test('catalog diagnoses duplicate identities and rejects redirected content directories', async (t) => {
  const { root, project } = await projectFixture({ t })
  const other = await projectFixture({ t })
  await symlink(other.root, join(root, 'content'), 'dir')
  await assert.rejects(create({ project }), /symbolic links/)
  assert.equal((await readdir(other.root)).length, 1)
  await rm(join(root, 'content'))
  const entry = await create({ project })
  const duplicate = join(root, 'content/posts/copied')
  await mkdir(duplicate)
  await writeFile(
    join(duplicate, 'index.md'),
    await readFile(join(root, entry.path, 'index.md')),
  )
  await reconcileContent({ project })
  const catalog = queryContentIndex({ projects: [project] })
  assert.equal(
    catalog.entries.filter((item) =>
      item.diagnostics.some((diagnostic) =>
        /Duplicate content ID/.test(diagnostic.message),
      ),
    ).length,
    2,
  )
  await assert.rejects(loadContent({ project, id: entry.id }), /Duplicate content ID/)
})

test(
  'Vite content API shares the catalog, accepts uploads and rejects cross-origin access',
  { timeout: 30_000 },
  async (t) => {
    const { root, project } = await projectFixture({ t })
    const { createServer } = await import('vite')
    const { agentCenterApiPlugin } = await import('../src/server/agentCenterApi')
    const server = await createServer({
      root,
      configFile: false,
      server: { host: '127.0.0.1', port: 0, hmr: false },
      plugins: [agentCenterApiPlugin({ root })],
    })
    t.after(() => server.close())
    await server.listen()
    const address = server.httpServer?.address()
    assert.ok(address && typeof address === 'object')
    const url = `http://127.0.0.1:${address.port}/api/content`
    const created = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: 'mutate',
        mutation: {
          action: 'create',
          category: 'posts',
          fields: { title: 'API post', type: 'announcement' },
        },
      }),
    })
    assert.equal(created.status, 200)
    const { entry } = await created.json()
    assert.equal(
      (await loadContent({ project, id: entry.id })).entry.metadata.title,
      'API post',
    )
    const upload = await fetch(
      url +
        '/media?' +
        new URLSearchParams({
          id: entry.id,
          expected: entry.token,
          name: 'preview.png',
        }),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: new Uint8Array(png),
      },
    )
    assert.equal(upload.status, 200)
    assert.equal((await upload.json()).entry.media[0].name, 'preview.png')
    const mediaUrl =
      url +
      '/media?' +
      new URLSearchParams({
        projectId: project.projectId,
        id: entry.id,
        name: 'preview.png',
      })
    const ranged = await fetch(mediaUrl, { headers: { Range: 'bytes=0-7' } })
    assert.equal(ranged.status, 206)
    assert.equal(ranged.headers.get('content-type'), 'image/png')
    assert.equal(ranged.headers.get('content-range'), `bytes 0-7/${png.length}`)
    assert.deepEqual(Buffer.from(await ranged.arrayBuffer()), png.subarray(0, 8))
    assert.equal(
      (await fetch(mediaUrl, { headers: { Range: 'bytes=100000-' } })).status,
      416,
    )
    assert.equal(
      (await fetch(mediaUrl.replace(project.projectId, 'unregistered'))).status,
      403,
    )
    assert.equal(
      (await fetch(mediaUrl, { headers: { Origin: 'https://example.com' } })).status,
      403,
    )
    const denied = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://example.com' },
      body: JSON.stringify({ operation: 'list' }),
    })
    assert.equal(denied.status, 403)
  },
)

test('a post with a legacy shortVersion still loads, rejects new ones, and drops it on save', async (t) => {
  const { root, project } = await projectFixture({ t })
  const folder = join(root, 'content/posts/legacy-short')
  await mkdir(folder, { recursive: true })
  const document = join(folder, 'index.md')
  await writeFile(
    document,
    `---\nschemaVersion: 1\nid: legacy-short\ntitle: Legacy short\ntype: reflection\ncreatedAt: ${FIXED_TIME}\nupdatedAt: ${FIXED_TIME}\nshortVersion: Old summary.\n---\nBody.\n`,
  )
  await reconcileContent({ project })
  const { entry } = await loadContent({ project, id: 'legacy-short' })
  assert.equal('shortVersion' in entry.metadata, false)
  await assert.rejects(() =>
    saveContent({
      project,
      request: {
        action: 'update',
        id: entry.id,
        expected: entry.token!,
        fields: { shortVersion: 'New summary.' } as never,
      },
    }),
  )
  await saveContent({
    project,
    request: {
      action: 'update',
      id: entry.id,
      expected: entry.token!,
      fields: { title: 'Legacy short, renamed' },
    },
  })
  assert.doesNotMatch(await readFile(document, 'utf8'), /shortVersion/)
})
