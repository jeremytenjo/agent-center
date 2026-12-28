import { stubApi, expectEveryRequestMocked, type ApiRequest } from './utils/stubApi'
import { afterEach, expect, test } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'
import { VideoStyleSettings } from '../../src/modules/content/ui/SocialAccounts/VideoStyleSettings'
import { DEFAULT_VIDEO_STYLE } from '../../src/modules/content/core/videoStyle/defaultVideoStyle'

afterEach(expectEveryRequestMocked)

type Stored = { global: string; project: string; override: boolean }

/** Answers the video style operations from an in-memory store, like the server. */
function stubVideoStyle(props: { stored: Stored; saves: ApiRequest['body'][] }) {
  const state = () => {
    const { global, project, override } = props.stored
    const effective = override
      ? project.trim()
        ? { source: 'project', prompt: project }
        : { source: 'default', prompt: DEFAULT_VIDEO_STYLE }
      : global.trim()
        ? { source: 'global', prompt: global }
        : { source: 'default', prompt: DEFAULT_VIDEO_STYLE }
    return {
      style: {
        global: { prompt: global, updatedAt: null },
        project: { override, prompt: project, updatedAt: null },
        effective,
      },
    }
  }
  stubApi(({ url, body }) => {
    if (!url.startsWith('/api/writing')) return undefined
    if (body.operation === 'videoStyle.get') return Response.json(state())
    if (body.operation === 'videoStyle.save') {
      props.saves.push(body)
      if (body.scope === 'global') props.stored.global = body.prompt
      else {
        props.stored.project = body.prompt
        props.stored.override = Boolean(body.override)
      }
      return Response.json(state())
    }
    return undefined
  })
}

const wrap = (node: React.ReactNode) => (
  <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
    {node}
  </SWRConfig>
)

test('the global video style starts from the default and saves an edited style', async () => {
  const saves: ApiRequest['body'][] = []
  const stored = { global: '', project: '', override: false }
  stubVideoStyle({ stored, saves })
  const screen = await render(wrap(<VideoStyleSettings scope='global' />))

  const editor = screen.getByRole('textbox', { name: 'Global video style' })
  await expect.element(editor).toHaveValue(DEFAULT_VIDEO_STYLE)
  await expect.element(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  await expect
    .element(screen.getByRole('button', { name: 'Reset to default' }))
    .not.toBeInTheDocument()

  await editor.fill('Vertical 1080x1920, 20 seconds, bold yellow captions.')
  await screen.getByRole('button', { name: 'Save' }).click()
  await expect.element(screen.getByRole('status')).toHaveTextContent('Saved')
  expect(saves).toEqual([
    {
      operation: 'videoStyle.save',
      scope: 'global',
      prompt: 'Vertical 1080x1920, 20 seconds, bold yellow captions.',
    },
  ])

  await screen.getByRole('button', { name: 'Reset to default' }).click()
  await expect.element(editor).toHaveValue(DEFAULT_VIDEO_STYLE)
  expect(saves.at(-1)).toEqual({
    operation: 'videoStyle.save',
    scope: 'global',
    prompt: '',
  })
})

test('a project inherits the global video style until it overrides it', async () => {
  const saves: ApiRequest['body'][] = []
  const stored = { global: 'Calm pacing, no music.', project: '', override: false }
  stubVideoStyle({ stored, saves })
  const screen = await render(
    wrap(<VideoStyleSettings scope='project' projectId='project-one' />),
  )

  await expect.element(screen.getByText('Global video style')).toBeVisible()
  await expect.element(screen.getByText('Calm pacing, no music.')).toBeVisible()
  await expect
    .element(screen.getByRole('button', { name: 'Edit global video style' }))
    .toBeVisible()

  await screen.getByRole('switch', { name: 'Override global video style' }).click()
  const editor = screen.getByRole('textbox', { name: 'Project video style' })
  // The override starts from the style the project inherited.
  await expect.element(editor).toHaveValue('Calm pacing, no music.')
  await editor.fill('Phone layout, 15 seconds, upbeat music.')
  await screen.getByRole('button', { name: 'Save' }).click()
  await expect.element(screen.getByRole('status')).toHaveTextContent('Saved')
  expect(saves).toEqual([
    {
      operation: 'videoStyle.save',
      scope: 'project',
      prompt: 'Phone layout, 15 seconds, upbeat music.',
      override: true,
    },
  ])

  await screen.getByRole('button', { name: 'Use global style' }).click()
  await expect.element(screen.getByText('Calm pacing, no music.')).toBeVisible()
  expect(saves.at(-1)).toEqual({
    operation: 'videoStyle.save',
    scope: 'project',
    prompt: '',
    override: false,
  })
})

test('a project shows the default video style when no global style is saved', async () => {
  stubVideoStyle({ stored: { global: '', project: '', override: false }, saves: [] })
  const screen = await render(
    wrap(<VideoStyleSettings scope='project' projectId='project-one' />),
  )
  await expect.element(screen.getByText('Default video style')).toBeVisible()
  await expect.element(screen.getByText(/Format: 3456x2234 at 30 fps/)).toBeVisible()
})
