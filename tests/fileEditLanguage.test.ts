import assert from 'node:assert/strict'
import test from 'node:test'
import { EditorState } from '@codemirror/state'
import { ensureSyntaxTree } from '@codemirror/language'
import { fileEditLanguage } from '../src/components/FileEdit/fileEditLanguage'

test('requested file types receive language parsing', () => {
  const fixtures = [
    { path: 'test.ts', text: 'const value: number = 1' },
    { path: 'test.js', text: 'const value = 1' },
    { path: 'test.cjs', text: 'module.exports = 1' },
    { path: 'test.mjs', text: 'export const value = 1' },
    { path: 'test.json', text: '{"value": 1}' },
    { path: 'test.toml', text: '[section]\nvalue = 1\n' },
    { path: 'test.md', text: '# Title\n' },
    { path: 'test.mdx', text: '# Title\n\n<Component />\n' },
  ]
  fixtures.forEach((fixture) => {
    const extensions = fileEditLanguage({ path: fixture.path }).extensions
    assert.ok(extensions.length, fixture.path)
    const state = EditorState.create({ doc: fixture.text, extensions })
    assert.ok(ensureSyntaxTree(state, fixture.text.length, 1000), fixture.path)
  })
})
