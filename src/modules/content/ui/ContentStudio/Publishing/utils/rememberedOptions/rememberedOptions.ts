import type { PublicationSelection } from '../../../../../../../schemas/publishing.schema'

type Options = PublicationSelection['options']

const storageKey = (props: { projectId: string; accountId: string }) =>
  `agent-center-publishing-options:${props.projectId}:${props.accountId}`

/** Options such as the subreddit or DEV tags, remembered per account on this machine. */
export function readRememberedOptions(props: { projectId: string; accountId: string }): {
  options: Options
} {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey(props)) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return { options: {} }
    return {
      options: Object.fromEntries(
        Object.entries(parsed).filter(
          ([, value]) => typeof value === 'string' || typeof value === 'boolean',
        ),
      ) as Options,
    }
  } catch {
    return { options: {} }
  }
}

export function writeRememberedOptions(props: {
  projectId: string
  accountId: string
  options: Options
}): void {
  try {
    localStorage.setItem(storageKey(props), JSON.stringify(props.options))
  } catch {
    // Storage can be full or disabled; options then last for this session only.
  }
}
