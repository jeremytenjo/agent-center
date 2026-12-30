import { readContentScheduling } from '../../../src/modules/content/core/scheduling/contentScheduling/contentScheduling'
import { readDailyContentState } from '../../../src/modules/content/core/scheduling/dailyContentState/dailyContentState'
import { dailyContentTiming } from '../../../src/modules/content/core/scheduling/dailyContentTiming/dailyContentTiming'
import { readPublishesHere } from '../../../src/modules/content/core/publishing/publishingPublisher/publishingPublisher'
import { postScheduledRuns, type ScheduleSource } from '../scheduler'

export function dailyContentSource(props: {
  projects: () => { path: string; available: boolean }[]
  globalRoot: () => string
  reportError?: (error: unknown) => void
}): ScheduleSource {
  return {
    id: 'daily-content',
    async peek({ now }) {
      const results = await Promise.allSettled(
        props
          .projects()
          .filter((project) => project.available)
          .map(async (project) => {
            if (!readPublishesHere({ repositoryRoot: project.path }).publishes)
              return null
            const { effective } = await readContentScheduling({
              root: project.path,
              globalRoot: props.globalRoot(),
            })
            if (!effective.enabled) return null
            const { state } = await readDailyContentState({ root: project.path })
            const timing = dailyContentTiming({
              settings: effective,
              now,
              lastDay: state.runs.at(-1)?.day,
            })
            return { directory: project.path, ...timing }
          }),
      )
      const active = results.flatMap((result) => {
        if (result.status === 'rejected') {
          props.reportError?.(result.reason)
          return []
        }
        return result.value ? [result.value] : []
      })
      const nextAt = active
        .flatMap((item) => (item.nextAt ? [item.nextAt] : []))
        .sort()[0]
      return {
        due: active.filter((item) => item.due).map((item) => item.directory),
        active: active.length > 0,
        ...(nextAt ? { next: { at: nextAt, label: 'Generate post drafts' } } : {}),
      }
    },
    async fire({ directory, server, fetch }) {
      await postScheduledRuns({
        directory,
        server,
        fetch,
        path: '/api/content/generation/scheduled-runs',
      })
    },
  }
}
