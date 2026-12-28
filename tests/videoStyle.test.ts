import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { DEFAULT_VIDEO_STYLE } from '../src/modules/content/core/videoStyle/defaultVideoStyle'
import { writingRequest } from '../src/modules/content/core/writing/writingRequest/writingRequest'
import { conversationInstructions } from '../src/server/agents/conversationInstructions/conversationInstructions'

type VideoStyle = {
  style: {
    global: { prompt: string }
    project: { override: boolean; prompt: string }
    effective: { source: string; prompt: string }
  }
}

test('video style is global with a per-project override and reaches the Content Agent', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ac-video-style-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const [root, other] = [join(directory, 'first'), join(directory, 'second')]
  for (const path of [root, other]) {
    await mkdir(path)
    execFileSync('git', ['init', '-q', path])
  }
  const call = async (request: Record<string, unknown>, from = root) =>
    (await writingRequest({ root: from, request })) as VideoStyle
  const instructions = () =>
    conversationInstructions({
      root,
      typeId: 'content-agent',
      typeName: 'Content Agent',
      systemPrompt: 'Make posts.',
    })

  // Without a saved style, the built-in default applies and the agent gets it.
  const initial = await call({ operation: 'videoStyle.get' })
  assert.deepEqual(initial.style.effective, {
    source: 'default',
    prompt: DEFAULT_VIDEO_STYLE,
  })
  assert.ok(
    (await instructions()).includes(
      `Video style (Agent Center default):\n${DEFAULT_VIDEO_STYLE}`,
    ),
  )

  // The agent gets the absolute paths of Agent Center's video tools, which exist.
  const tools =
    /Agent Center's video tools: `([^`]+frameRecorder\.mjs)` \(frame recorder\) and `([^`]+captionedClip\.html)`/.exec(
      await instructions(),
    )
  assert.ok(tools, 'the instructions name the video tools')
  for (const path of tools.slice(1)) assert.ok(existsSync(path), path)

  await call({ operation: 'videoStyle.save', scope: 'global', prompt: 'Calm, no music.' })
  const second = await call({ operation: 'videoStyle.get' }, other)
  assert.deepEqual(second.style.effective, {
    source: 'global',
    prompt: 'Calm, no music.',
  })
  assert.match(await instructions(), /Video style \(global\):\nCalm, no music\./)

  // The video style is separate from the writing style.
  const writing = (await writingRequest({
    root,
    request: { operation: 'style.get' },
  })) as VideoStyle
  assert.equal(writing.style.effective.source, 'none')

  const overridden = await call({
    operation: 'videoStyle.save',
    scope: 'project',
    override: true,
    prompt: 'Vertical, 15 seconds.',
  })
  assert.deepEqual(overridden.style.effective, {
    source: 'project',
    prompt: 'Vertical, 15 seconds.',
  })
  assert.match(
    await instructions(),
    /Video style \(project override\):\nVertical, 15 seconds\./,
  )
  const otherStillGlobal = await call({ operation: 'videoStyle.get' }, other)
  assert.equal(otherStillGlobal.style.effective.source, 'global')

  // The override is a tracked file in the project, and editing it directly applies.
  const file = join(root, 'content', 'video-style.md')
  assert.equal(await readFile(file, 'utf8'), 'Vertical, 15 seconds.\n')
  await writeFile(file, 'Square, 10 seconds.\n')
  const edited = await call({ operation: 'videoStyle.get' })
  assert.deepEqual(edited.style.effective, {
    source: 'project',
    prompt: 'Square, 10 seconds.',
  })
  assert.equal(edited.style.project.override, true)

  const reverted = await call({
    operation: 'videoStyle.save',
    scope: 'project',
    override: false,
    prompt: '',
  })
  assert.equal(reverted.style.effective.source, 'global')
  assert.equal(existsSync(file), false)

  const reset = await call({ operation: 'videoStyle.save', scope: 'global', prompt: '' })
  assert.equal(reset.style.effective.source, 'default')

  const task = await conversationInstructions({
    root,
    typeId: 'task',
    typeName: 'Task',
    systemPrompt: 'Help.',
  })
  assert.doesNotMatch(task, /Video style \(/)
})

test('project style overrides are files in content/ and refuse links', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ac-style-file-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const root = join(directory, 'project')
  await mkdir(root)
  execFileSync('git', ['init', '-q', root])
  const call = async (request: Record<string, unknown>) =>
    (await writingRequest({ root, request })) as VideoStyle

  await call({
    operation: 'style.save',
    scope: 'project',
    override: true,
    prompt: 'Short and plain.',
  })
  assert.equal(
    await readFile(join(root, 'content', 'writing-style.md'), 'utf8'),
    'Short and plain.\n',
  )
  assert.equal((await call({ operation: 'style.get' })).style.effective.source, 'project')

  // An override file that is a link is ignored on read and refused on save.
  const outside = join(directory, 'outside.md')
  await writeFile(outside, 'Elsewhere.')
  await symlink(outside, join(root, 'content', 'video-style.md'))
  assert.equal(
    (await call({ operation: 'videoStyle.get' })).style.project.override,
    false,
  )
  await assert.rejects(
    call({ operation: 'videoStyle.save', scope: 'project', override: true, prompt: 'x' }),
    /must be a regular file/,
  )
  assert.equal(await readFile(outside, 'utf8'), 'Elsewhere.')
})
