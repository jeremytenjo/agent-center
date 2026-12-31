import { readDailyContentState } from '../dailyContentState/dailyContentState'
import { conversationWorking } from '../conversationWorking/conversationWorking'

/** The longest a nightly run holds the queue before the next project may start. */
export const DAILY_RUN_MAX_MS = 3 * 60 * 60_000

/** How long a just-claimed run holds the queue while its conversation is created. */
const STARTING_MS = 5 * 60_000

/**
 * Whether a project's latest nightly content run is still going: claimed in
 * the last few minutes and still starting, or its conversation is working.
 * The nightly queue starts the next project only once this is false.
 */
export async function dailyRunInProgress(props: {
  root: string
  now: Date
}): Promise<boolean> {
  const { state } = await readDailyContentState({ root: props.root })
  const run = state.runs.at(-1)
  if (!run || run.status !== 'started') return false
  const age = props.now.getTime() - Date.parse(run.at)
  if (age > DAILY_RUN_MAX_MS) return false
  if (!run.conversationIds.length) return age < STARTING_MS
  for (const conversationId of run.conversationIds) {
    if (
      await conversationWorking({
        root: props.root,
        conversationId,
        startedAt: run.at,
        now: props.now,
        maxMs: DAILY_RUN_MAX_MS,
      })
    )
      return true
  }
  return false
}
