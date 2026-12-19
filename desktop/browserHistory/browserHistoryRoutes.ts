import { z } from 'zod'
import { appRoute } from '../appWindows/appWindow'
import { mergeBrowserHistory, normalizeBrowserHistoryEntry } from './browserHistory'
import {
  readBrowserFavorites,
  readBrowserHistory,
  toggleBrowserFavorite,
  writeBrowserFavorites,
  writeBrowserHistory,
} from './browserHistoryStore'

const SWITCHING = 'Project is switching.'

/** The Browser panel's per-project history and favorites. */
export function browserHistoryRoutes(props: { userData: string }) {
  const { userData } = props
  return [
    appRoute({
      channel: 'browser-history:load',
      mode: 'invoke',
      sender: 'appFrame',
      denied: SWITCHING,
      handle: ({ target }) => ({
        entries: readBrowserHistory({ userData, project: target.project }),
      }),
    }),
    appRoute({
      channel: 'browser-history:record',
      mode: 'invoke',
      sender: 'appFrame',
      denied: SWITCHING,
      args: [z.unknown()],
      handle: ({ target, args: [props] }) => {
        const entry = normalizeBrowserHistoryEntry(
          (props as { entry?: unknown } | undefined)?.entry,
        )
        if (!entry) throw new Error('Invalid history entry')
        const { project } = target
        writeBrowserHistory({
          userData,
          project,
          entries: mergeBrowserHistory(readBrowserHistory({ userData, project }), [
            entry,
          ]),
        })
        return null
      },
    }),
    appRoute({
      channel: 'browser-favorites:load',
      mode: 'invoke',
      sender: 'appFrame',
      denied: SWITCHING,
      handle: ({ target }) => ({
        entries: readBrowserFavorites({ userData, project: target.project }),
      }),
    }),
    appRoute({
      channel: 'browser-favorites:set',
      mode: 'invoke',
      sender: 'appFrame',
      denied: SWITCHING,
      invalid: 'Invalid favorite',
      args: [z.object({ entry: z.unknown(), favorite: z.boolean() })],
      handle: ({ target, args: [props] }) => {
        const entry = normalizeBrowserHistoryEntry(props.entry)
        if (!entry) throw new Error('Invalid favorite')
        const { project } = target
        const { entries } = toggleBrowserFavorite({
          entries: readBrowserFavorites({ userData, project }),
          entry,
          favorite: props.favorite,
        })
        writeBrowserFavorites({ userData, project, entries })
        return { entries }
      },
    }),
  ]
}
