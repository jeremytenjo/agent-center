import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildGitRemoteLink,
  parseGitRemoteUrl,
} from '../src/modules/sourceControl/core/gitRemote/gitRemote'

test('reads hosted remotes without exposing credentials', () => {
  const { remote } = parseGitRemoteUrl({
    url: 'https://token:secret@github.com/acme/widgets.git',
  })
  assert.deepEqual(remote, {
    host: 'github',
    hostname: 'github.com',
    repositoryUrl: 'https://github.com/acme/widgets',
  })
})

test('reads scp-like, ssh, and HTTPS remotes', () => {
  assert.deepEqual(parseGitRemoteUrl({ url: 'git@github.com:acme/widgets.git' }).remote, {
    host: 'github',
    hostname: 'github.com',
    repositoryUrl: 'https://github.com/acme/widgets',
  })
  assert.deepEqual(
    parseGitRemoteUrl({
      url: 'ssh://git@gitlab.com/acme/platform/widgets.git',
    }).remote,
    {
      host: 'gitlab',
      hostname: 'gitlab.com',
      repositoryUrl: 'https://gitlab.com/acme/platform/widgets',
    },
  )
  assert.deepEqual(
    parseGitRemoteUrl({ url: 'https://bitbucket.org/acme/widgets' }).remote,
    {
      host: 'bitbucket',
      hostname: 'bitbucket.org',
      repositoryUrl: 'https://bitbucket.org/acme/widgets',
    },
  )
})

test('detects the common hosted Git services', () => {
  assert.equal(
    parseGitRemoteUrl({ url: 'https://codeberg.org/acme/widgets' }).remote?.host,
    'codeberg',
  )
  assert.equal(
    parseGitRemoteUrl({ url: 'https://gitea.example.com/acme/widgets' }).remote?.host,
    'gitea',
  )
  assert.equal(
    parseGitRemoteUrl({ url: 'https://forgejo.example.com/acme/widgets' }).remote?.host,
    'forgejo',
  )
  assert.equal(
    parseGitRemoteUrl({ url: 'git@git.sr.ht:~acme/widgets' }).remote?.host,
    'sourcehut',
  )
  assert.equal(
    parseGitRemoteUrl({
      url: 'https://gitlab.example.com/acme/widgets',
    }).remote?.host,
    'gitlab',
  )
  assert.equal(
    parseGitRemoteUrl({
      url: 'https://github.example.com/acme/widgets',
    }).remote?.host,
    'github',
  )
  assert.equal(
    parseGitRemoteUrl({ url: 'https://git.example.com/acme/widgets' }).remote?.host,
    'generic',
  )
})

test('links each host to its branch view', () => {
  assert.equal(
    buildGitRemoteLink({
      remote: 'origin',
      url: 'git@github.com:acme/widgets.git',
      branch: 'feat/new ui',
    }).link?.branchUrl,
    'https://github.com/acme/widgets/tree/feat/new%20ui',
  )
  assert.equal(
    buildGitRemoteLink({
      remote: 'origin',
      url: 'https://gitlab.com/acme/platform/widgets.git',
      branch: 'main',
    }).link?.branchUrl,
    'https://gitlab.com/acme/platform/widgets/-/tree/main',
  )
  assert.equal(
    buildGitRemoteLink({
      remote: 'origin',
      url: 'https://bitbucket.org/acme/widgets.git',
      branch: 'main',
    }).link?.branchUrl,
    'https://bitbucket.org/acme/widgets/src/main',
  )
  assert.equal(
    buildGitRemoteLink({
      remote: 'origin',
      url: 'https://codeberg.org/acme/widgets',
      branch: 'main',
    }).link?.branchUrl,
    'https://codeberg.org/acme/widgets/src/branch/main',
  )
  assert.equal(
    buildGitRemoteLink({
      remote: 'origin',
      url: 'git@git.sr.ht:~acme/widgets',
      branch: 'main',
    }).link?.branchUrl,
    'https://git.sr.ht/~acme/widgets/tree/main',
  )
})

test('links Azure DevOps remotes through the v3 ssh layout', () => {
  const { link } = buildGitRemoteLink({
    remote: 'origin',
    url: 'git@ssh.dev.azure.com:v3/acme/platform/widgets',
    branch: 'main',
  })
  assert.equal(link?.host, 'azure-devops')
  assert.equal(link?.repositoryUrl, 'https://dev.azure.com/acme/platform/_git/widgets')
  assert.equal(
    link?.branchUrl,
    'https://dev.azure.com/acme/platform/_git/widgets?version=GBmain',
  )
  assert.equal(
    buildGitRemoteLink({
      remote: 'origin',
      url: 'https://dev.azure.com/acme/platform/_git/widgets',
      branch: 'main',
    }).link?.branchUrl,
    'https://dev.azure.com/acme/platform/_git/widgets?version=GBmain',
  )
})

test('falls back to the repository root when the host has no branch layout', () => {
  const { link } = buildGitRemoteLink({
    remote: 'origin',
    url: 'https://git.example.com/team/widgets.git',
    branch: 'main',
  })
  assert.equal(link?.host, 'generic')
  assert.equal(link?.repositoryUrl, 'https://git.example.com/team/widgets')
  assert.equal(link?.branchUrl, 'https://git.example.com/team/widgets')
})

test('skips detached heads and local remotes', () => {
  const detached = buildGitRemoteLink({
    remote: 'origin',
    url: 'git@github.com:acme/widgets.git',
    branch: 'HEAD',
  })
  assert.equal(detached.link?.branch, '')
  assert.equal(detached.link?.branchUrl, 'https://github.com/acme/widgets')
  assert.deepEqual(parseGitRemoteUrl({ url: '../widgets' }), { remote: null })
  assert.deepEqual(parseGitRemoteUrl({ url: 'file:///Users/me/widgets' }), {
    remote: null,
  })
  assert.deepEqual(parseGitRemoteUrl({ url: 'https://github.com/acme' }), {
    remote: null,
  })
  assert.deepEqual(
    buildGitRemoteLink({ remote: 'origin', url: '/tmp/repo', branch: 'main' }),
    {
      link: null,
    },
  )
})
