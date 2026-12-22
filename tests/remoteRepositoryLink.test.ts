import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'

import { RemoteRepositoryLink } from '../src/modules/sourceControl/ui/SourceControl/RemoteRepositoryLink'
import type { GitRemoteLink } from '../src/modules/sourceControl/core/gitRemote/gitRemote'

const link: GitRemoteLink = {
  remote: 'origin',
  host: 'github',
  hostname: 'github.com',
  repositoryUrl: 'https://github.com/acme/widgets',
  branch: 'main',
  branchUrl: 'https://github.com/acme/widgets/tree/main',
}

test('renders a host-branded link to the current branch', () => {
  const html = renderToStaticMarkup(createElement(RemoteRepositoryLink, { link }))
  assert.match(html, /href="https:\/\/github.com\/acme\/widgets\/tree\/main"/)
  assert.match(html, /target="_blank"/)
  assert.match(html, /rel="noopener noreferrer"/)
  assert.match(html, /aria-label="Open main on GitHub"/)
  assert.match(html, /<svg[^>]*fill-current/)
  assert.match(html, /<path d="/)
})

test('labels the repository root when there is no branch view', () => {
  const html = renderToStaticMarkup(
    createElement(RemoteRepositoryLink, {
      link: { ...link, branch: '', branchUrl: link.repositoryUrl },
    }),
  )
  assert.match(html, /aria-label="Open repository on GitHub"/)
  assert.match(html, /href="https:\/\/github.com\/acme\/widgets"/)
})

test('names an unknown host instead of claiming a brand', () => {
  const html = renderToStaticMarkup(
    createElement(RemoteRepositoryLink, {
      link: {
        ...link,
        host: 'generic',
        hostname: 'git.example.com',
        repositoryUrl: 'https://git.example.com/team/widgets',
        branchUrl: 'https://git.example.com/team/widgets',
      },
    }),
  )
  assert.match(html, /aria-label="Open repository on git.example.com"/)
  assert.match(html, /<svg/)
})
