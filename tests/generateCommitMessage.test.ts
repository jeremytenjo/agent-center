import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  cleanCommitMessage,
  countDiffLines,
  formatPrompt,
  isLowSignalDiffFile,
  selectDiffFiles,
} from '../src/core/sourceControl/generateCommitMessage'
import type { SourceControlFile } from '../src/core/sourceControl/sourceControl'

const makeFile = (path: string): SourceControlFile => ({
  path,
  status: 'M',
  untracked: false,
  staged: false,
  unstaged: true,
})

test('isLowSignalDiffFile flags lockfiles, minified bundles, maps, and snapshots', () => {
  assert.equal(isLowSignalDiffFile('package-lock.json'), true)
  assert.equal(isLowSignalDiffFile('packages/app/pnpm-lock.yaml'), true)
  assert.equal(isLowSignalDiffFile('.storybook/storybook.lock'), true)
  assert.equal(isLowSignalDiffFile('dist/app.min.js'), true)
  assert.equal(isLowSignalDiffFile('tests/__snapshots__/a.snap'), true)
  assert.equal(isLowSignalDiffFile('src/components/ui/ErrorMessage.tsx'), false)
})

test('selectDiffFiles prioritizes code over docs/content and excludes lockfiles when signal files exist', () => {
  const files = [
    makeFile('package-lock.json'),
    makeFile('content/posts/foo/index.md'),
    makeFile('docs/guide.md'),
    makeFile('src/pages/WorkspacePage/WebsiteToolbar.tsx'),
    makeFile('src/components/ui/ErrorMessage/ErrorMessage.tsx'),
  ]
  assert.deepEqual(
    selectDiffFiles(files).map((file) => file.path),
    [
      'src/pages/WorkspacePage/WebsiteToolbar.tsx',
      'src/components/ui/ErrorMessage/ErrorMessage.tsx',
      'content/posts/foo/index.md',
      'docs/guide.md',
    ],
  )
})

test('selectDiffFiles falls back to lockfiles when only lockfiles changed', () => {
  const files = [makeFile('package-lock.json'), makeFile('.storybook/storybook.lock')]
  assert.deepEqual(
    selectDiffFiles(files).map((file) => file.path),
    ['package-lock.json', '.storybook/storybook.lock'],
  )
})

test('countDiffLines ignores +++ and --- headers and counts real additions/deletions', () => {
  const diff = [
    'diff --git a/a.ts b/a.ts',
    '--- a/a.ts',
    '+++ b/a.ts',
    '@@ -1,2 +1,3 @@',
    ' const keep = true',
    '-const old = 1',
    '+const next = 2',
    '+const extra = 3',
  ].join('\n')
  assert.deepEqual(countDiffLines(diff), { additions: 2, deletions: 1 })
})

test('cleanCommitMessage strips code fences, preambles, quotes, and bullets', () => {
  assert.equal(
    cleanCommitMessage('```text\nfeat(ui): add ErrorMessage component\n```'),
    'feat(ui): add ErrorMessage component',
  )
  assert.equal(
    cleanCommitMessage('Here is the commit message:\n`fix(browser): clear stale error`'),
    'fix(browser): clear stale error',
  )
  assert.equal(
    cleanCommitMessage('Commit message: "refactor: extract helper"'),
    'refactor: extract helper',
  )
  assert.equal(
    cleanCommitMessage('- chore: update dependencies'),
    'chore: update dependencies',
  )
  assert.throws(() => cleanCommitMessage('```\n   \n```'), /empty commit message/i)
})

test('formatPrompt includes file count and recent commit subjects when provided', () => {
  const prompt = formatPrompt({
    branch: 'main',
    files: ['src/a.ts (+4/-1)', 'package-lock.json [M]'],
    diff: '### src/a.ts (+4/-1)\n+const a = 1',
    recentCommits: ['feat(ui): add ErrorMessage', 'fix(browser): clear error on reload'],
  })
  assert.match(
    prompt,
    /Changed files \(2\): src\/a\.ts \(\+4\/-1\), package-lock\.json \[M\]/,
  )
  assert.match(prompt, /Recent commits:\n- feat\(ui\): add ErrorMessage/)
})
