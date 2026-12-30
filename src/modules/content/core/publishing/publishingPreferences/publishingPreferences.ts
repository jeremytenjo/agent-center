import {
  contentSchedulingSchema,
  DEFAULT_CONTENT_SCHEDULING,
} from '../../../../../schemas/contentScheduling.schema'
import { projectDataDirectory } from '../../../../../core/storage/projectDataDirectory/projectDataDirectory'
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { globalProviderRoot } from '../../../../../core/agents/providerSource/providerSource'
import { contentError } from '../../content/contentRepository/utils/contentFiles'

const publishingPreferencesSchema = z.strictObject({
  /** Schedule an agent's publishing plan without asking the person to confirm it. */
  autoSchedulePlans: z.boolean(),
  daily: contentSchedulingSchema.default(DEFAULT_CONTENT_SCHEDULING),
})
export type PublishingPreferences = z.output<typeof publishingPreferencesSchema>

const DEFAULTS: PublishingPreferences = {
  autoSchedulePlans: true,
  daily: DEFAULT_CONTENT_SCHEDULING,
}

/**
 * App-wide Content Studio publishing preferences, beside Agent Center's other
 * global settings so Agent Center and Agent Center Preview share them.
 */
const preferencesFile = (props: { root: string }) =>
  join(projectDataDirectory({ root: props.root }), 'publishing-preferences.json')

/** The global settings root this process was started with, if any. */
export const publishingPreferencesRoot = () => globalProviderRoot()

/** On by default: a missing or unreadable file means automatic scheduling. */
export function readPublishingPreferences(props: { root: string | null }): {
  preferences: PublishingPreferences
} {
  if (!props.root) return { preferences: DEFAULTS }
  try {
    const parsed = publishingPreferencesSchema.safeParse(
      JSON.parse(readFileSync(preferencesFile({ root: props.root }), 'utf8')),
    )
    if (parsed.success) return { preferences: parsed.data }
  } catch {
    /* Fall back to the defaults. */
  }
  return { preferences: DEFAULTS }
}

export function writePublishingPreferences(props: {
  root: string
  preferences: z.input<typeof publishingPreferencesSchema>
}): { preferences: PublishingPreferences } {
  const preferences = publishingPreferencesSchema.parse(props.preferences)
  mkdirSync(projectDataDirectory({ root: props.root }), { recursive: true, mode: 0o700 })
  const file = preferencesFile({ root: props.root })
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(preferences, null, 2)}\n`, { mode: 0o600 })
  chmodSync(temporary, 0o600)
  renameSync(temporary, file)
  return { preferences }
}

/**
 * Turns automatic scheduling of agent plans on or off. Like other publishing
 * changes, it runs only after the desktop's native confirmation.
 */
export function setAutoSchedulePlans(props: { enabled: boolean; describe?: boolean }) {
  const { root } = publishingPreferencesRoot()
  if (!root)
    contentError({ message: 'Open Agent Center desktop to change scheduling settings.' })
  if (props.describe)
    return {
      confirmation: props.enabled
        ? {
            title: 'Schedule planned posts automatically?',
            detail:
              'When an agent proposes a publishing schedule, Agent Center schedules every send it can without asking you to confirm. Anything it cannot schedule stays under Planned schedule.',
          }
        : {
            title: 'Confirm planned posts yourself?',
            detail:
              'Schedules agents propose wait under Planned schedule until you confirm them.',
          },
    }
  const { preferences } = readPublishingPreferences({ root })
  return writePublishingPreferences({
    root,
    preferences: { ...preferences, autoSchedulePlans: props.enabled },
  })
}
