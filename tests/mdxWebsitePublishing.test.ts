import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'

import { defaultPublishingRegistry } from '../src/modules/content/core/publishing/defaultPublishingRegistry/defaultPublishingRegistry'
import {
  PublishingFailure,
  type PublishingAccount,
  type PublishingPayload,
} from '../src/modules/content/core/publishing/publishingAdapters/publishingAdapters'
import { mdxWebsiteAdapter } from '../src/modules/content/core/publishing/publishingAdapters/mdxWebsite/mdxWebsite'
import { markdownToWebsiteMdx } from '../src/modules/content/core/publishing/publishingAdapters/mdxWebsite/utils/markdownToWebsiteMdx'
import { readWebsiteDocument } from '../src/modules/content/core/publishing/publishingAdapters/mdxWebsite/utils/websiteDocument'

const site = 'https://www.example.com'
const repo = 'owner/site'
const manifest = {
  $comment: 'test',
  schemaVersion: 1,
  siteUrl: site,
  branch: 'main',
  contentRoot: 'content',
  author: 'jane-doe',
  collections: {
    posts: { route: '/blog', types: ['article', 'tutorial', 'experiment'] },
    changelogs: { route: '/build-log', types: ['update', 'changelog', 'announcement'] },
  },
  media: {
    directory: 'public/images/posts',
    publicPath: '/images/posts',
    maxImageBytes: 1572864,
    imageExtensions: ['.png', '.jpg', '.webp'],
  },
  searchIndex: '/search-index.json',
}
const account: PublishingAccount = {
  id: 'account-1',
  destination: 'mdx-website',
  externalId: repo,
  displayName: repo,
  permissions: ['repository:push'],
  capabilities: [],
  checkedAt: Date.now(),
  connected: true,
}
const image = Buffer.from('89504e470d0a1a0a', 'hex')
const imageMedia = {
  name: 'Hero Shot.png',
  size: image.length,
  alt: 'The new pet runner',
  fingerprint: createHash('sha256').update(image).digest('hex'),
}
const payload = (overrides: Partial<PublishingPayload> = {}): PublishingPayload => ({
  projectId: 'project',
  contentId: 'pet-runner',
  revision: 'r1',
  destination: 'mdx-website',
  adapterVersion: 1,
  title: 'Prototyping the pet runner',
  description: 'How the endless runner came together.',
  text: ['Intro with {braces} and a < sign.\n\n![The new pet runner](Hero%20Shot.png)'],
  media: [imageMedia],
  options: { category: 'game-development', projects: 'pet-portraits' },
  entry: {
    category: 'posts',
    type: 'update',
    tags: ['Godot', 'Game Dev'],
    relatedPosts: ['older-post', 'not-on-site'],
  },
  ...overrides,
})

const gitSha = (value: string) => createHash('sha1').update(value).digest('hex')

/** An in-memory GitHub repository and website. */
function mockWebsite() {
  const blobs = new Map<string, Buffer>()
  const trees = new Map<string, Map<string, string>>()
  const commits = new Map<string, string>()
  const treeId = (files: Map<string, string>) =>
    gitSha(JSON.stringify([...files].sort(([a], [b]) => a.localeCompare(b))))
  const addTree = (files: Map<string, string>) => {
    const id = treeId(files)
    trees.set(id, files)
    return id
  }
  const blob = (bytes: Buffer) => {
    const id = gitSha(bytes.toString('base64'))
    blobs.set(id, bytes)
    return id
  }
  const initial = new Map<string, string>([
    ['publishing.json', blob(Buffer.from(JSON.stringify(manifest)))],
    ['content/projects/pet-portraits.json', blob(Buffer.from('{}'))],
  ])
  let head = gitSha('root')
  commits.set(head, addTree(initial))
  let searchIndex: { id: string; path: string }[] = [
    { id: 'older-post', path: '/blog/older' },
  ]
  let page: { status: number; html: string } = { status: 404, html: '' }
  const pushes: string[] = []

  const files = () => trees.get(commits.get(head)!)!
  const json = (value: unknown, status = 200) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    const method = init?.method ?? 'GET'
    const body = init?.body
      ? JSON.parse(Buffer.from(init.body as Uint8Array).toString())
      : undefined
    if (url.origin === site) {
      if (url.pathname === '/search-index.json') return json(searchIndex)
      return new Response(page.html, { status: page.status })
    }
    const path = url.pathname.replace('/repos/' + repo, '')
    if (path === '') return json({ full_name: repo, permissions: { push: true } })
    if (path.startsWith('/contents/')) {
      const file = decodeURIComponent(path.slice('/contents/'.length))
      const id = files().get(file)
      return id
        ? json({
            type: 'file',
            sha: id,
            encoding: 'base64',
            content: blobs.get(id)!.toString('base64'),
          })
        : json({ message: 'Not Found' }, 404)
    }
    if (path === '/git/ref/heads/main') return json({ object: { sha: head } })
    if (path.startsWith('/git/commits/'))
      return json({ sha: head, tree: { sha: commits.get(path.split('/').at(-1)!) } })
    if (path === '/git/blobs' && method === 'POST')
      return json({ sha: blob(Buffer.from(body.content, 'base64')) })
    if (path === '/git/trees' && method === 'POST') {
      const next = new Map(trees.get(body.base_tree)!)
      for (const entry of body.tree)
        if (entry.sha === null) next.delete(entry.path)
        else next.set(entry.path, entry.sha)
      return json({ sha: addTree(next) })
    }
    if (path === '/git/commits' && method === 'POST') {
      const id = gitSha(body.message + body.tree + body.parents.join())
      commits.set(id, body.tree)
      return json({ sha: id })
    }
    if (path === '/git/refs/heads/main' && method === 'PATCH') {
      head = body.sha
      pushes.push(body.sha)
      return json({ object: { sha: head } })
    }
    return json({ message: 'unexpected ' + method + ' ' + path }, 400)
  }
  const read = (file: string) => {
    const id = files().get(file)
    return id ? blobs.get(id)!.toString('utf8') : undefined
  }
  return {
    adapter: mdxWebsiteAdapter({ fetch }).adapter,
    read,
    paths: () => [...files().keys()],
    pushes,
    setSearchIndex: (value: typeof searchIndex) => (searchIndex = value),
    setPage: (value: typeof page) => (page = value),
  }
}

const media = [{ info: imageMedia, bytes: image }]
const publish = (website: ReturnType<typeof mockWebsite>, value = payload()) =>
  website.adapter.publish!({
    payload: value,
    account,
    token: 'token',
    part: 0,
    previous: [],
    media,
  })

test('the MDX website adapter is registered with a consistent contract', () => {
  const adapter = defaultPublishingRegistry.get('mdx-website')
  assert.ok(adapter)
  assert.equal(adapter.includeEntryMetadata, true)
  assert.equal(adapter.accountTargetScope, 'any')
})

test('Markdown becomes MDX the website accepts without changing code or prose', () => {
  const { mdx, errors, warnings, images } = markdownToWebsiteMdx({
    markdown: [
      '# Overview',
      '',
      'Use {props} when a < b, but keep \\{escaped}.',
      '',
      'See <https://example.com/docs> for more.<br>',
      '',
      '<!-- note to self -->',
      '',
      '    const x = { a: 1 }',
      '',
      '```ts',
      'const y = <T,>(value: T) => ({ value })',
      '```',
      '',
      'Inline `{code}` stays.',
      '',
      '![Shot](shot.png)',
    ].join('\n'),
    media: { 'shot.png': '/images/posts/id/abc-shot.png' },
  })
  assert.deepEqual(errors, [])
  assert.deepEqual(images, ['shot.png'])
  assert.match(warnings.join(' '), /moved down one level/)
  assert.equal(
    mdx,
    [
      '## Overview',
      '',
      'Use \\{props\\} when a \\< b, but keep \\{escaped\\}.',
      '',
      'See [https://example.com/docs](https://example.com/docs) for more.<br />',
      '',
      '```',
      'const x = { a: 1 }',
      '```',
      '',
      '```ts',
      'const y = <T,>(value: T) => ({ value })',
      '```',
      '',
      'Inline `{code}` stays.',
      '',
      '![Shot](/images/posts/id/abc-shot.png)',
      '',
    ].join('\n'),
  )
})

test('Markdown the website cannot represent is reported, never dropped', () => {
  const { errors } = markdownToWebsiteMdx({
    markdown: [
      '<div class="x">hi</div>',
      '',
      '![](missing.png)',
      '',
      '![Remote](https://cdn.example.org/a.png)',
      '',
      '- item',
      '',
      '      indented code in a list',
    ].join('\n'),
    media: {},
  })
  assert.equal(errors.length, 5)
  assert.match(errors.join('\n'), /Raw HTML/)
  assert.match(errors.join('\n'), /alternative text/)
  assert.match(errors.join('\n'), /Select the image "missing.png"/)
  assert.match(errors.join('\n'), /Attach "https:\/\/cdn.example.org\/a.png"/)
  assert.match(errors.join('\n'), /fenced code block/)
})

test('validation explains missing website fields before anything is sent', async () => {
  const { adapter } = mdxWebsiteAdapter({
    fetch: async () => assert.fail('validate must not call the network'),
  })
  const source = { path: 'content/posts/x', milestones: [] }
  const project = {} as never
  const manual = await adapter.validate({ payload: payload(), project, source })
  assert.deepEqual(manual.errors, [])
  const { errors } = await adapter.validate({
    payload: payload({
      description: undefined,
      options: {},
      media: [
        ...payload().media,
        { name: 'demo.mp4', size: 10, fingerprint: 'f'.repeat(64) },
      ],
    }),
    account,
    project,
    source,
  })
  assert.match(errors.join('\n'), /website category/)
  assert.match(errors.join('\n'), /Add a description/)
  assert.match(errors.join('\n'), /Videos are not committed/)
})

test('publishing writes the document and its image in one commit', async () => {
  const website = mockWebsite()
  const { receipt } = await publish(website)
  assert.equal(receipt.url, site + '/build-log/prototyping-the-pet-runner')
  assert.equal(receipt.verification, 'provider-confirmed')
  assert.equal(website.pushes.length, 1)
  assert.equal(receipt.id, website.pushes[0])
  const text = website.read('content/changelogs/prototyping-the-pet-runner/index.mdx')!
  const document = readWebsiteDocument(text)!
  const imagePath = `/images/posts/pet-runner/${imageMedia.fingerprint.slice(0, 12)}-hero-shot.png`
  assert.deepEqual(
    { ...document.data, publishedAt: undefined },
    {
      schemaVersion: 1,
      id: 'pet-runner',
      slug: 'prototyping-the-pet-runner',
      title: 'Prototyping the pet runner',
      description: 'How the endless runner came together.',
      type: 'update',
      category: 'game-development',
      status: 'published',
      publishedAt: undefined,
      author: 'jane-doe',
      projects: ['pet-portraits'],
      tags: ['godot', 'game-dev'],
      thumbnail: { src: imagePath, alt: 'The new pet runner' },
      related: ['older-post'],
    },
  )
  assert.match(String(document.data.publishedAt), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/)
  assert.equal(
    document.body,
    `\nIntro with \\{braces\\} and a \\< sign.\n\n![The new pet runner](${imagePath})\n`,
  )
  assert.ok(website.paths().includes('public' + imagePath))
})

test('publishing again with the same content does not create a commit', async () => {
  const website = mockWebsite()
  const first = await publish(website)
  const second = await publish(website)
  assert.equal(website.pushes.length, 1)
  assert.equal(second.receipt.id, first.receipt.id)
})

test('publishing refuses unknown projects and slugs owned by another entry', async () => {
  const website = mockWebsite()
  await assert.rejects(
    publish(website, payload({ options: { category: 'games', projects: 'nope' } })),
    (error) =>
      error instanceof PublishingFailure && /no project "nope"/.test(error.message),
  )
  await publish(website)
  await assert.rejects(
    publish(website, payload({ contentId: 'another-post' })),
    (error) =>
      error instanceof PublishingFailure && /different entry/.test(error.message),
  )
  assert.equal(website.pushes.length, 1)
})

test('an edit that changes the slug moves the file and redirects the old URL', async () => {
  const website = mockWebsite()
  const { receipt } = await publish(website)
  const original = readWebsiteDocument(
    website.read('content/changelogs/prototyping-the-pet-runner/index.mdx')!,
  )!
  const edited = payload({
    title: 'The pet runner prototype',
    options: { ...payload().options, slug: 'pet-runner-prototype' },
  })
  const result = await website.adapter.update!({
    token: 'token',
    account,
    receipt,
    payload: edited,
    previous: payload(),
  })
  assert.equal(result.receipt.url, site + '/build-log/pet-runner-prototype')
  assert.equal(
    website.read('content/changelogs/prototyping-the-pet-runner/index.mdx'),
    undefined,
  )
  const moved = readWebsiteDocument(
    website.read('content/changelogs/pet-runner-prototype/index.mdx')!,
  )!
  assert.deepEqual(moved.data.redirectFrom, ['prototyping-the-pet-runner'])
  assert.equal(moved.data.publishedAt, original.data.publishedAt)
  assert.ok(moved.data.updatedAt)
})

test('an edit cannot add images that were never published', async () => {
  const website = mockWebsite()
  const { receipt } = await publish(website, payload({ media: [], text: ['Text only.'] }))
  await assert.rejects(
    website.adapter.update!({
      token: 'token',
      account,
      receipt,
      payload: payload(),
      previous: payload(),
    }),
    /not on the website yet/,
  )
})

test('removing unpublishes the entry once and keeps the file', async () => {
  const website = mockWebsite()
  const { receipt } = await publish(website)
  const remove = () =>
    website.adapter.remove!({ token: 'token', account, receipt, payload: payload() })
  assert.deepEqual(await remove(), { removed: true })
  const file = 'content/changelogs/prototyping-the-pet-runner/index.mdx'
  assert.equal(readWebsiteDocument(website.read(file)!)!.data.status, 'unpublished')
  assert.deepEqual(await remove(), { removed: true })
  assert.equal(website.pushes.length, 2)
})

test('verification checks the deployed page, not the commit', async () => {
  const website = mockWebsite()
  const { receipt } = await publish(website)
  const verify = () =>
    website.adapter.verify!({ token: 'token', account, receipt, payload: payload() })
  assert.deepEqual(await verify(), { verified: false })
  website.setPage({
    status: 200,
    html: `<html><head><title>Prototyping the pet runner</title><link rel="canonical" href="${receipt.url}"/></head></html>`,
  })
  assert.deepEqual(await verify(), { verified: true })
  website.setPage({
    status: 200,
    html: `<link rel="canonical" href="${site}/somewhere-else"/>Prototyping the pet runner`,
  })
  assert.deepEqual(await verify(), { verified: false })
})

test('connecting requires push access and a publishing manifest', async () => {
  const website = mockWebsite()
  const { identity } = await website.adapter.connect!({
    token: 'token',
    target: repo,
    project: {} as never,
  })
  assert.equal(identity.externalId, repo)
  assert.equal(identity.displayName, 'owner/site (www.example.com)')
  await assert.rejects(
    website.adapter.connect!({
      token: 'token',
      target: 'not a repo',
      project: {} as never,
    }),
    /owner\/repo/,
  )
})

test('inline HTML in prose, such as generics, is shown as text with a warning', () => {
  const { mdx, errors, warnings } = markdownToWebsiteMdx({
    markdown: 'Return an Array<string> here.',
    media: {},
  })
  assert.deepEqual(errors, [])
  assert.equal(mdx, 'Return an Array\\<string> here.\n')
  assert.match(warnings.join(' '), /shown as text/)
})
