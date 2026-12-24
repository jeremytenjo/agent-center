import { contentError } from '../../../../content/contentRepository/utils/contentFiles'
import { ERROR_CODES } from '../../../../../../../core/errors/AgentCenterError'

/** Refuses an edit made against a profile version that is no longer active. */
export function checkProfileVersion(props: { current: number; expected?: number }) {
  if (props.expected !== undefined && props.current !== props.expected)
    contentError({
      message: 'The writing profile changed. Reload it before editing.',
      code: ERROR_CODES.staleVersion,
    })
}
