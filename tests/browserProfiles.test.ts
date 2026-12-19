import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  browserProfilesFile,
  createBrowserProfile,
  DEFAULT_BROWSER_PROFILE_ID,
  deleteBrowserProfile,
  ISOLATED_BROWSER_PROFILE_ID,
  projectPreviewPartition,
  readBrowserProfilesSnapshot,
  selectProjectBrowserProfile,
  SHARED_PREVIEW_PARTITION,
} from '../desktop/browserProfiles/browserProfiles'
import { projectIsolation } from '../desktop/projects/projectIsolation/projectIsolation'

function withTempUserData(run: (userData: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ac-browser-profiles-'))
  try {
    run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('projects share the default preview partition until switched', () => {
  withTempUserData((userData) => {
    const first = projectPreviewPartition({ userData, project: '/repo/one' })
    const second = projectPreviewPartition({ userData, project: '/repo/two' })
    assert.equal(first.profileId, DEFAULT_BROWSER_PROFILE_ID)
    assert.equal(second.profileId, DEFAULT_BROWSER_PROFILE_ID)
    assert.equal(first.partition, SHARED_PREVIEW_PARTITION)
    assert.equal(second.partition, SHARED_PREVIEW_PARTITION)
  })
})

test('isolated profile gives each project its own partition', () => {
  withTempUserData((userData) => {
    selectProjectBrowserProfile({
      userData,
      project: '/repo/one',
      profileId: ISOLATED_BROWSER_PROFILE_ID,
    })
    selectProjectBrowserProfile({
      userData,
      project: '/repo/two',
      profileId: ISOLATED_BROWSER_PROFILE_ID,
    })
    const first = projectPreviewPartition({ userData, project: '/repo/one' })
    const second = projectPreviewPartition({ userData, project: '/repo/two' })
    assert.equal(
      first.partition,
      projectIsolation({ userData, project: '/repo/one' }).previewPartition,
    )
    assert.equal(
      second.partition,
      projectIsolation({ userData, project: '/repo/two' }).previewPartition,
    )
    assert.notEqual(first.partition, second.partition)
    assert.notEqual(first.partition, SHARED_PREVIEW_PARTITION)
  })
})

test('custom profiles can be shared across projects and deleted cleanly', () => {
  withTempUserData((userData) => {
    const created = createBrowserProfile({
      userData,
      project: '/repo/one',
      name: 'Work',
    })
    assert.equal(created.profile.name, 'Work')
    assert.equal(created.snapshot.activeProfileId, created.profile.id)
    assert.equal(created.changed, true)

    selectProjectBrowserProfile({
      userData,
      project: '/repo/two',
      profileId: created.profile.id,
    })

    const first = projectPreviewPartition({ userData, project: '/repo/one' })
    const second = projectPreviewPartition({ userData, project: '/repo/two' })
    assert.equal(first.partition, second.partition)
    assert.notEqual(first.partition, SHARED_PREVIEW_PARTITION)

    assert.throws(
      () => createBrowserProfile({ userData, project: '/repo/one', name: 'work' }),
      /already exists/i,
    )
    assert.throws(
      () => createBrowserProfile({ userData, project: '/repo/one', name: 'Default' }),
      /built-in/i,
    )
    assert.throws(
      () =>
        deleteBrowserProfile({
          userData,
          project: '/repo/one',
          profileId: DEFAULT_BROWSER_PROFILE_ID,
        }),
      /cannot be deleted/i,
    )

    const deleted = deleteBrowserProfile({
      userData,
      project: '/repo/one',
      profileId: created.profile.id,
    })
    assert.equal(deleted.snapshot.activeProfileId, DEFAULT_BROWSER_PROFILE_ID)
    assert.equal(deleted.snapshot.profiles.length, 0)
    assert.deepEqual(deleted.affectedProjects.sort(), ['/repo/one', '/repo/two'])
    assert.equal(deleted.partition, first.partition)
    assert.equal(
      projectPreviewPartition({ userData, project: '/repo/two' }).profileId,
      DEFAULT_BROWSER_PROFILE_ID,
    )
  })
})

test('corrupt browser-profiles.json falls back to default', () => {
  withTempUserData((userData) => {
    writeFileSync(browserProfilesFile({ userData }).file, '{not-json', 'utf8')
    const { snapshot } = readBrowserProfilesSnapshot({ userData, project: '/repo/one' })
    assert.equal(snapshot.activeProfileId, DEFAULT_BROWSER_PROFILE_ID)
    assert.deepEqual(snapshot.profiles, [])
  })
})

test('global browser (empty project key) always uses the built-in default profile', () => {
  withTempUserData((userData) => {
    const created = createBrowserProfile({
      userData,
      project: '/repo/one',
      name: 'Work',
    })
    selectProjectBrowserProfile({
      userData,
      project: '',
      profileId: created.profile.id,
    })
    const globalSession = projectPreviewPartition({ userData, project: '' })
    assert.equal(globalSession.profileId, DEFAULT_BROWSER_PROFILE_ID)
    assert.equal(globalSession.partition, SHARED_PREVIEW_PARTITION)
  })
})
