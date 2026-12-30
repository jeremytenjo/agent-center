import { existsSync, lstatSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import { dirname, join, relative, isAbsolute } from 'node:path'
import { readProjectConfig } from '../../../../../core/repositories/projectConfig/projectConfig'
import {
  contentSchedulingSchema,
  contentSchedulingOverridesSchema,
  type ContentSchedulingOverrides,
} from '../../../../../schemas/contentScheduling.schema'
import {
  publishingPreferencesRoot,
  readPublishingPreferences,
  writePublishingPreferences,
} from '../../publishing/publishingPreferences/publishingPreferences'
import {
  readContentFile,
  replaceContentFile,
} from '../../content/contentRepository/utils/contentFiles'
import { readDailyContentState } from '../dailyContentState/dailyContentState'
import { dailyContentTiming } from '../dailyContentTiming/dailyContentTiming'

async function overridesFile(props: { root: string }) {
  const config = await readProjectConfig({ root: props.root })
  if (config.diagnostics.length) throw new Error(config.diagnostics[0]!.message)
  const root = await realpath(props.root)
  const parent = await realpath(join(root, config.file ? dirname(config.file) : '.'))
  const path = relative(root, parent)
  if (path.startsWith('..') || isAbsolute(path))
    throw new Error('Scheduling settings must stay inside the project.')
  return { file: join(parent, 'content-scheduling.json') }
}
export async function readContentScheduling(props: {
  root?: string
  globalRoot?: string | null
}) {
  const globalRoot =
    props.globalRoot === undefined ? publishingPreferencesRoot().root : props.globalRoot
  const defaults = readPublishingPreferences({ root: globalRoot }).preferences.daily
  let overrides: ContentSchedulingOverrides = {}
  if (props.root) {
    const { file } = await overridesFile({ root: props.root })
    if (existsSync(file) || lstatSync(file, { throwIfNoEntry: false })) {
      overrides = contentSchedulingOverridesSchema.parse(
        JSON.parse(readContentFile({ path: file, limit: 16_384 }).bytes.toString()),
      )
    }
  }
  return {
    defaults,
    overrides,
    effective: contentSchedulingSchema.parse({ ...defaults, ...overrides }),
  }
}
export async function contentSchedulingView(props: { root?: string }) {
  const settings = await readContentScheduling(props)
  const { state } = props.root
    ? await readDailyContentState({ root: props.root })
    : { state: { runs: [] } }
  const lastRun = state.runs.at(-1) ?? null
  const { nextAt } = dailyContentTiming({
    settings: settings.effective,
    now: new Date(),
    lastDay: lastRun?.day,
  })
  return { ...settings, lastRun, nextAt }
}
export async function setContentScheduling(props: {
  root?: string
  settings: ContentSchedulingOverrides
  describe?: boolean
}) {
  const settings = contentSchedulingOverridesSchema.parse(props.settings)
  const current = await readContentScheduling({ root: props.root })
  contentSchedulingSchema.parse({ ...current.defaults, ...settings })
  if (props.describe)
    return {
      confirmation: {
        title: 'Save daily content scheduling?',
        detail: props.root
          ? 'Save project overrides in content-scheduling.json. Existing posts stay unchanged.'
          : 'Update global defaults for projects that inherit them. Existing posts stay unchanged.',
      },
    }
  if (props.root) {
    const { file } = await overridesFile({ root: props.root })
    replaceContentFile({
      path: file,
      bytes: JSON.stringify(settings, null, 2) + '\n',
      check: () => {
        if (existsSync(file)) readContentFile({ path: file, limit: 16_384 })
      },
    })
  } else {
    const { root } = publishingPreferencesRoot()
    if (!root) throw new Error('Open Agent Center desktop to change global settings.')
    const { preferences } = readPublishingPreferences({ root })
    writePublishingPreferences({
      root,
      preferences: {
        ...preferences,
        daily: contentSchedulingSchema.parse({ ...current.defaults, ...settings }),
      },
    })
  }
  return contentSchedulingView({ root: props.root })
}
