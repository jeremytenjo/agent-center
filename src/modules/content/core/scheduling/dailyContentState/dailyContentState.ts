import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { projectDataDirectory } from '../../../../../core/storage/projectDataDirectory/projectDataDirectory'
import { withLocalStoreLock } from '../../../../../core/agents/notifications/notifications'
import { dailyContentRunSchema } from '../../../../../schemas/contentScheduling.schema'

const stateSchema = z.object({ runs: z.array(dailyContentRunSchema) })
const fileFor = (props: { root: string }) =>
  join(projectDataDirectory(props), 'daily-content-runs.json')
export async function readDailyContentState(props: { root: string }) {
  const text = await readFile(fileFor(props), 'utf8').catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return '{"runs":[]}'
      throw error
    },
  )
  return { state: stateSchema.parse(JSON.parse(text)) }
}
export async function mutateDailyContentState<T>(props: {
  root: string
  mutate: (state: z.output<typeof stateSchema>) => T
}) {
  return withLocalStoreLock({
    root: props.root,
    name: 'daily-content-runs',
    run: async () => {
      const { state } = await readDailyContentState({ root: props.root })
      const result = props.mutate(state)
      state.runs = state.runs.slice(-366)
      const file = fileFor(props)
      await mkdir(dirname(file), { recursive: true })
      const temporary = `${file}.${randomUUID()}.tmp`
      await writeFile(temporary, JSON.stringify(stateSchema.parse(state), null, 2) + '\n')
      await copyFile(file, file + '.bak').catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
      })
      await rename(temporary, file)
      return { result }
    },
  })
}
