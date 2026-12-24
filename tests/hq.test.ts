import assert from 'node:assert/strict'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  addHqChartToDashboard,
  listHqCharts,
  readHqDashboard,
  saveHqChart,
  seedHqCharts,
} from '../src/modules/hq/core/hqCharts/hqCharts'
import {
  createHqFolder,
  createHqPage,
  deleteHqPage,
  listHqPages,
  orderHqPages,
  readHqPage,
  renameHqPage,
  saveHqPage,
  setHqPageImportant,
} from '../src/modules/hq/core/hqPages/hqPages'
import { hqAssetSource } from '../src/modules/hq/core/hqImages/hqImages'
import {
  hqProjectId,
  listHqProjects,
  resolveHqProject,
} from '../src/modules/hq/core/hqProjectId/hqProjectId'
import { listHqEntries, writeHqEntry } from '../src/modules/hq/core/hqEntries/hqEntries'
import {
  parseHqPage,
  serializeHqPage,
} from '../src/modules/hq/core/hqFrontMatter/hqFrontMatter'
import { runPosthogHogql } from '../src/modules/hq/core/posthogQuery/posthogQuery'
import { callHqTool } from '../src/modules/hq/server/hqTools/hqTools'
import {
  filterSlashCommands,
  type SlashCommand,
} from '../src/components/markdown/MarkdownEditor/utils/slashCommands/slashCommands'
import {
  hqMediaPath,
  hqPageHref,
  hqPageIdFromHref,
} from '../src/modules/hq/ui/utils/hqPageLinks/hqPageLinks'
import { hqChartSpecSchema } from '../src/schemas/hq.schema'

import { writeProjectConfig } from './helpers/fixtures'

const withRoot = async (run: (root: string) => Promise<void>): Promise<void> => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-hq-'))
  try {
    await run(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('front matter round-trips without growing the body', () => {
  const { source } = serializeHqPage({
    frontMatter: { title: 'Roadmap', kind: 'note' },
    body: '# Plan\n\nShip it.\n',
  })
  const first = parseHqPage({ source })
  assert.equal(first.frontMatter.title, 'Roadmap')
  assert.equal(first.body, '# Plan\n\nShip it.\n')
  const again = serializeHqPage({ frontMatter: first.frontMatter, body: first.body })
  assert.equal(again.source, source)
  assert.deepEqual(parseHqPage({ source: 'No front matter' }), {
    frontMatter: {},
    body: 'No front matter',
  })
})

test('pages nest, reorder and delete with their sub-pages', async () => {
  await withRoot(async (root) => {
    const { page: roadmap } = await createHqPage({ root, title: 'Roadmap' })
    assert.equal(roadmap.id, 'roadmap')
    assert.equal(roadmap.file, 'hq/roadmap.md')
    const { page: q1 } = await createHqPage({
      root,
      parentId: 'roadmap',
      title: 'Q1 goals',
    })
    assert.equal(q1.id, 'roadmap/q1-goals')
    const { page: again } = await createHqPage({ root, title: 'Roadmap' })
    assert.equal(again.id, 'roadmap-2')
    // Reserved folders never become pages.
    const { page: journal } = await createHqPage({ root, title: 'Journal' })
    assert.equal(journal.id, 'journal-page')

    await orderHqPages({ root, order: ['roadmap-2', 'journal-page', 'roadmap'] })
    const { pages } = await listHqPages({ root })
    assert.deepEqual(
      pages.map((page) => page.id),
      ['roadmap-2', 'journal-page', 'roadmap'],
    )
    assert.deepEqual(
      pages[2]!.children.map((page) => page.id),
      ['roadmap/q1-goals'],
    )
    await assert.rejects(
      orderHqPages({ root, order: ['roadmap', 'roadmap/q1-goals'] }),
      /share one parent/,
    )

    await deleteHqPage({ root, id: 'roadmap' })
    await assert.rejects(stat(join(root, 'hq', 'roadmap')))
    await assert.rejects(readHqPage({ root, id: 'roadmap/q1-goals' }), /was not found/)
  })
})

test('folders create directories, hold pages, avoid reserved names and delete cleanly', async () => {
  await withRoot(async (root) => {
    const { folder } = await createHqFolder({ root, title: 'Product' })
    assert.equal(folder.id, 'product')
    assert.equal(folder.isFolder, true)
    assert.equal((await stat(join(root, 'hq', 'product'))).isDirectory(), true)

    const { folder: reserved } = await createHqFolder({ root, title: 'Journal' })
    assert.equal(reserved.id, 'journal-folder')

    await createHqPage({ root, parentId: 'product', title: 'Specs' })
    const { pages } = await listHqPages({ root })
    const listed = pages.find((item) => item.id === 'product')
    assert.equal(listed?.isFolder, true)
    assert.deepEqual(
      listed?.children.map((child) => child.id),
      ['product/specs'],
    )

    await deleteHqPage({ root, id: 'product' })
    await assert.rejects(stat(join(root, 'hq', 'product')))
  })
})

test('a save from an older revision is refused and other front matter is kept', async () => {
  await withRoot(async (root) => {
    const { page } = await writeHqEntry({
      root,
      kind: 'standup',
      title: 'Standup',
      markdown: 'Yesterday: X',
      date: '2026-12-18',
      job: 'daily-standup',
    })
    const saved = await saveHqPage({
      root,
      id: page.id,
      title: 'Standup (edited)',
      body: 'Yesterday: Y\n',
      revision: page.revision,
    })
    assert.equal(saved.page.kind, 'standup')
    assert.equal(saved.page.job, 'daily-standup')
    assert.equal(saved.page.body, 'Yesterday: Y\n')
    await assert.rejects(
      saveHqPage({
        root,
        id: page.id,
        title: 'Stale',
        body: 'Z',
        revision: page.revision,
      }),
      /changed since you opened/,
    )
  })
})

test('page ids cannot leave HQ or follow a symbolic link', async () => {
  await withRoot(async (root) => {
    await assert.rejects(readHqPage({ root, id: '../secret' }), /page id/)
    await assert.rejects(readHqPage({ root, id: 'Roadmap' }), /page id/)
    const outside = join(root, 'outside')
    await mkdir(outside)
    await writeFile(join(outside, 'leak.md'), 'secret')
    await mkdir(join(root, 'hq'), { recursive: true })
    await symlink(outside, join(root, 'hq', 'linked'))
    await assert.rejects(readHqPage({ root, id: 'linked/leak' }), /symbolic links/)
    assert.deepEqual((await listHqPages({ root })).pages, [])
  })
})

test('the old notes file moves into HQ once, with its images', async () => {
  await withRoot(async (root) => {
    const nested = join(root, 'tools')
    await mkdir(join(nested, 'agent-center.notes.assets'), { recursive: true })
    await writeProjectConfig({ root: nested, source: 'export default {}\n' })
    await writeFile(
      join(nested, 'agent-center.notes.md'),
      '# Notes\n\n![shot](./agent-center.notes.assets/shot.png)\n',
    )
    await writeFile(join(nested, 'agent-center.notes.assets', 'shot.png'), 'png')

    const { directory, pages } = await listHqPages({ root })
    assert.equal(directory, 'tools/hq')
    assert.deepEqual(
      pages.map((page) => page.id),
      ['notes'],
    )
    const { page } = await readHqPage({ root, id: 'notes' })
    assert.equal(page.title, 'Notes')
    assert.match(page.body, /!\[shot\]\(\.\/assets\/shot\.png\)/)
    assert.equal(await readFile(join(nested, 'hq', 'assets', 'shot.png'), 'utf8'), 'png')
    await assert.rejects(stat(join(nested, 'agent-center.notes.md')))
    await assert.rejects(stat(join(nested, 'agent-center.notes.assets')))
    // A second look changes nothing.
    await listHqPages({ root })
    assert.deepEqual(await readdir(join(nested, 'hq')), ['assets', 'notes.md'])
  })
})

test('journal entries get one file per kind and day and list newest first', async () => {
  await withRoot(async (root) => {
    const first = await writeHqEntry({
      root,
      kind: 'standup',
      title: 'Standup',
      markdown: 'one',
      date: '2026-12-17',
    })
    const second = await writeHqEntry({
      root,
      kind: 'standup',
      title: 'Standup again',
      markdown: 'two',
      date: '2026-12-17',
    })
    await writeHqEntry({
      root,
      kind: 'step-back',
      title: 'Week',
      markdown: 'three',
      date: '2026-12-18',
    })
    assert.equal(first.page.id, 'journal/2026/12/2026-12-17-standup')
    assert.equal(second.page.id, 'journal/2026/12/2026-12-17-standup-2')
    const { entries } = await listHqEntries({ root })
    assert.deepEqual(
      entries.map((entry) => [entry.date, entry.kind]),
      [
        ['2026-12-18', 'step-back'],
        ['2026-12-17', 'standup'],
        ['2026-12-17', 'standup'],
      ],
    )
    assert.equal((await listHqEntries({ root, kind: 'step-back' })).entries.length, 1)
    // The journal is not part of the page tree.
    assert.deepEqual((await listHqPages({ root })).pages, [])
  })
})

test('chart specs are validated and the dashboard only lists saved charts', async () => {
  await withRoot(async (root) => {
    assert.equal(
      hqChartSpecSchema.safeParse({
        id: 'Bad Id',
        title: 'x',
        query: 'SELECT 1',
        chart: { type: 'line' },
      }).success,
      false,
    )
    await assert.rejects(
      saveHqChart({
        root,
        chart: { id: 'ok', title: 'x', query: 'SELECT 1', chart: { type: 'gauge' } },
      }),
      /chart\.type/,
    )
    await saveHqChart({
      root,
      chart: {
        id: 'signups',
        title: 'Signups',
        query: 'SELECT 1',
        chart: { type: 'number' },
      },
    })
    await assert.rejects(addHqChartToDashboard({ root, chartId: 'missing' }), /not found/)
    await addHqChartToDashboard({ root, chartId: 'signups', size: 'sm' })
    await addHqChartToDashboard({ root, chartId: 'signups', size: 'lg' })
    assert.deepEqual((await readHqDashboard({ root })).dashboard.widgets, [
      { chartId: 'signups', size: 'lg' },
    ])
    await seedHqCharts({ root })
    await seedHqCharts({ root })
    const { charts } = await listHqCharts({ root })
    assert.equal(charts.length, 5)
    assert.equal((await readHqDashboard({ root })).dashboard.widgets.length, 5)
  })
})

test('HogQL results are bounded and PostHog errors are reported', async () => {
  const rows = Array.from({ length: 600 }, (_, index) => [index])
  const calls: { url: string; body: string; auth: string }[] = []
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({
      url,
      body: String(init.body),
      auth: String((init.headers as Record<string, string>).Authorization),
    })
    return new Response(JSON.stringify({ columns: ['n'], results: rows }), {
      status: 200,
    })
  }) as unknown as typeof fetch
  const { result } = await runPosthogHogql({
    settings: { host: 'https://us.posthog.com/', projectId: '42' },
    apiKey: 'phx_test',
    query: 'SELECT 1',
    fetcher,
  })
  assert.equal(calls[0]!.url, 'https://us.posthog.com/api/projects/42/query/')
  assert.equal(calls[0]!.auth, 'Bearer phx_test')
  assert.equal(JSON.parse(calls[0]!.body).query.kind, 'HogQLQuery')
  assert.equal(result.rows.length, 500)
  assert.equal(result.truncated, true)

  const failing = (async () =>
    new Response(JSON.stringify({ detail: 'Bad query' }), {
      status: 400,
    })) as unknown as typeof fetch
  await assert.rejects(
    runPosthogHogql({
      settings: { host: 'https://us.posthog.com', projectId: '42' },
      apiKey: 'phx_test',
      query: 'SELEC',
      fetcher: failing,
    }),
    /PostHog answered 400: Bad query/,
  )
})

test('HQ tools reach only registered projects, by id', async () => {
  await withRoot(async (root) => {
    const project = join(root, 'app')
    await mkdir(join(project, '.git'), { recursive: true })
    const projectsFile = join(root, 'projects.json')
    await writeFile(
      projectsFile,
      JSON.stringify({ projects: [{ name: 'App', path: project }] }),
    )

    const { projects } = listHqProjects({ projectsFile })
    assert.deepEqual(projects, [
      { id: hqProjectId({ path: project }).id, name: 'App', path: project },
    ])
    const id = projects[0]!.id
    assert.throws(
      () => resolveHqProject({ projectsFile, id: project }),
      /hq_list_projects/,
    )
    assert.throws(
      () => resolveHqProject({ projectsFile, id: '0123456789ab' }),
      /No registered/,
    )

    const listed = await callHqTool({ projectsFile, name: 'hq_list_projects', args: {} })
    assert.deepEqual(listed.result, { projects: [{ id, name: 'App' }] })
    await callHqTool({
      projectsFile,
      name: 'hq_write_entry',
      args: {
        projectId: id,
        kind: 'brief',
        title: 'Brief',
        markdown: 'Hi',
        date: '2026-12-18',
      },
    })
    assert.match(
      await readFile(
        join(project, 'hq', 'journal', '2026', '12', '2026-12-18-brief.md'),
        'utf8',
      ),
      /kind: brief/,
    )
    const written = await callHqTool({
      projectsFile,
      name: 'hq_write_page',
      args: { projectId: id, title: 'Plan', markdown: 'v1' },
    })
    const pageId = (written.result as { page: { id: string } }).page.id
    await callHqTool({
      projectsFile,
      name: 'hq_write_page',
      args: { projectId: id, pageId, title: 'Plan', markdown: 'v2' },
    })
    assert.equal((await readHqPage({ root: project, id: pageId })).page.body, 'v2')
    await assert.rejects(
      callHqTool({ projectsFile, name: 'hq_list_pages', args: { projectId: '../etc' } }),
      /hq_list_projects/,
    )
  })
})

test('page links are relative Markdown links and images stay inside HQ', () => {
  assert.equal(hqPageHref({ from: 'notes', to: 'roadmap/q1' }).href, './roadmap/q1.md')
  assert.equal(hqPageHref({ from: 'roadmap/q1', to: 'notes' }).href, '../notes.md')
  assert.equal(hqPageHref({ from: 'roadmap/q1', to: 'roadmap' }).href, '../roadmap.md')
  assert.equal(hqPageHref({ from: 'a/b/c', to: 'a/d' }).href, '../d.md')
  assert.equal(hqPageIdFromHref({ from: 'roadmap/q1', href: '../notes.md' }).id, 'notes')
  assert.equal(
    hqPageIdFromHref({ from: 'notes', href: './roadmap/q1.md' }).id,
    'roadmap/q1',
  )
  assert.equal(hqPageIdFromHref({ from: 'notes', href: '../../x.md' }).id, null)
  assert.equal(hqPageIdFromHref({ from: 'notes', href: 'https://a.dev/x.md' }).id, null)
  assert.equal(hqAssetSource({ pageId: 'a/b', name: 'x.png' }).src, '../assets/x.png')
  assert.equal(
    hqMediaPath({ directory: 'hq', pageId: 'a/b', src: '../assets/x.png' }).path,
    'hq/assets/x.png',
  )
  assert.equal(
    hqMediaPath({ directory: 'hq', pageId: 'a', src: '../../x.png' }).path,
    null,
  )
})

test('the / menu filters commands by label, id and keyword', () => {
  const command = (id: string, label: string, keywords?: string[]): SlashCommand => ({
    id,
    label,
    keywords,
    icon: (() => null) as unknown as SlashCommand['icon'],
    run: () => undefined,
  })
  const commands = [command('heading-1', 'Heading 1', ['h1']), command('chart', 'Chart')]
  assert.deepEqual(
    filterSlashCommands({ commands, query: 'h1' }).commands.map((item) => item.id),
    ['heading-1'],
  )
  assert.equal(filterSlashCommands({ commands, query: '' }).commands.length, 2)
  assert.equal(filterSlashCommands({ commands, query: 'zzz' }).commands.length, 0)
})

test('marks a page important and lists the flag until it is removed', async () => {
  await withRoot(async (root) => {
    await createHqPage({ root, title: 'Roadmap' })
    await createHqPage({ root, parentId: 'roadmap', title: 'Q1 goals' })
    const { page } = await setHqPageImportant({
      root,
      id: 'roadmap/q1-goals',
      important: true,
    })
    assert.equal(page.id, 'roadmap/q1-goals')
    const source = await readFile(join(root, 'hq/roadmap/q1-goals.md'), 'utf8')
    assert.match(source, /important: true/)
    const listed = await listHqPages({ root })
    const roadmap = listed.pages.find((item) => item.id === 'roadmap')
    assert.equal(roadmap?.important, undefined)
    assert.equal(roadmap?.children[0]?.important, true)

    await setHqPageImportant({ root, id: 'roadmap/q1-goals', important: false })
    const cleared = await readFile(join(root, 'hq/roadmap/q1-goals.md'), 'utf8')
    assert.doesNotMatch(cleared, /important/)
    await assert.rejects(setHqPageImportant({ root, id: 'missing', important: true }))
  })
})

test('renames a page title in place and renames a folder with its children and order', async () => {
  await withRoot(async (root) => {
    await createHqPage({ root, title: 'Notes', body: 'Keep body' })
    await createHqFolder({ root, title: 'Product' })
    await createHqPage({ root, parentId: 'product', title: 'Alpha' })
    await createHqPage({ root, parentId: 'product', title: 'Beta' })
    await orderHqPages({ root, order: ['product', 'notes'] })
    await orderHqPages({ root, order: ['product/beta', 'product/alpha'] })

    const renamedPage = await renameHqPage({
      root,
      id: 'notes',
      title: 'Meeting Notes',
    })
    assert.deepEqual(renamedPage, { id: 'notes', title: 'Meeting Notes' })
    const loaded = await readHqPage({ root, id: 'notes' })
    assert.equal(loaded.page.title, 'Meeting Notes')
    assert.equal(loaded.page.body.trim(), 'Keep body')

    const renamedFolder = await renameHqPage({
      root,
      id: 'product',
      title: 'Engineering',
    })
    assert.deepEqual(renamedFolder, { id: 'engineering', title: 'Engineering' })
    const { pages } = await listHqPages({ root })
    assert.deepEqual(
      pages.map((item) => item.id),
      ['engineering', 'notes'],
    )
    assert.deepEqual(
      pages[0]?.children.map((item) => item.id),
      ['engineering/beta', 'engineering/alpha'],
    )
    await assert.rejects(renameHqPage({ root, id: 'missing', title: 'Nope' }))
  })
})
