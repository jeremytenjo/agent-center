import assert from 'node:assert/strict'
import test from 'node:test'
import { EditorState } from '@codemirror/state'
import { ensureSyntaxTree } from '@codemirror/language'
import { classHighlighter, highlightTree, tagHighlighter, tags } from '@lezer/highlight'
import { fileEditLanguage } from '../src/modules/workspace/ui/FileEdit/fileEditLanguage'

test('requested file types receive language parsing and labels', () => {
  const fixtures = [
    { path: 'test.ts', text: 'const value: number = 1', label: 'TypeScript' },
    {
      path: 'test.tsx',
      text: 'export const App = () => <div />',
      label: 'TypeScript JSX',
    },
    { path: 'test.js', text: 'const value = 1', label: 'JavaScript' },
    { path: 'test.cjs', text: 'module.exports = 1', label: 'JavaScript' },
    { path: 'test.mjs', text: 'export const value = 1', label: 'JavaScript' },
    { path: 'test.json', text: '{"value": 1}', label: 'JSON' },
    { path: 'tsconfig.jsonc', text: '{"value": 1}', label: 'JSON' },
    { path: 'config.yml', text: 'name: test\n', label: 'YAML' },
    { path: 'config.yaml', text: 'name: test\n', label: 'YAML' },
    { path: 'deploy.sh', text: 'echo "ok"\n', label: 'Shell' },
    { path: '.env.local', text: 'PORT=3000\n', label: 'Shell' },
    { path: 'styles.scss', text: '.a { color: red; }\n', label: 'CSS' },
    { path: 'test.toml', text: '[section]\nvalue = 1\n', label: 'TOML' },
    { path: 'test.md', text: '# Title\n', label: 'Markdown' },
    { path: 'test.mdx', text: '# Title\n\n<Component />\n', label: 'MDX' },
  ]
  fixtures.forEach((fixture) => {
    const { extensions, label } = fileEditLanguage({ path: fixture.path })
    assert.equal(label, fixture.label, fixture.path)
    assert.ok(extensions.length, fixture.path)
    const state = EditorState.create({ doc: fixture.text, extensions })
    assert.ok(ensureSyntaxTree(state, fixture.text.length, 1000), fixture.path)
  })
  assert.equal(fileEditLanguage({ path: 'README.txt' }).label, 'Plain text')
})

test('Markdown highlights front matter, headings, inline code and fenced languages', () => {
  const text =
    '---\nname: example\n---\n# Title\n\nUse `command`.\n\n```ts\nconst value: number = 1\n```\n'
  const state = EditorState.create({
    doc: text,
    extensions: fileEditLanguage({ path: 'SKILL.md' }).extensions,
  })
  const tree = ensureSyntaxTree(state, text.length, 1000)
  assert.ok(tree)
  const spans: { text: string; classes: string }[] = []
  highlightTree(
    tree,
    [classHighlighter, tagHighlighter([{ tag: tags.monospace, class: 'tok-monospace' }])],
    (from, to, classes) => spans.push({ text: text.slice(from, to), classes }),
  )
  assert.ok(tree.toString().includes('Frontmatter'))
  assert.ok(
    spans.some(
      (span) => span.text.includes('name') && span.classes.includes('tok-propertyName'),
    ),
  )
  assert.ok(
    spans.some(
      (span) => span.text.includes('Title') && span.classes.includes('tok-heading'),
    ),
  )
  assert.ok(
    spans.some(
      (span) => span.text.includes('command') && span.classes.includes('tok-monospace'),
    ),
  )
  assert.ok(
    spans.some((span) => span.text === 'const' && span.classes.includes('tok-keyword')),
  )
})
