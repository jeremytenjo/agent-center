import { contentError } from '../../content/contentRepository/utils/contentFiles'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'

const credentialPattern =
  /-----BEGIN [^-\n]*PRIVATE KEY-----|\b(?:bearer|basic)\s+[a-z0-9._~+/=-]{20,}|\b(?:sk-[a-z0-9_-]{16,}|gh[pousr]_[a-z0-9]{20,}|github_pat_[a-z0-9_]{20,}|AKIA[A-Z0-9]{16})\b|[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i

export function checkWritingCredentials(props: { value: unknown }): void {
  if (typeof props.value === 'string' && credentialPattern.test(props.value))
    contentError({
      code: ERROR_CODES.invalidArguments,
      message:
        'Remove the embedded credential from the writing material before saving it.',
    })
  if (props.value && typeof props.value === 'object')
    Object.values(props.value).forEach((value) => checkWritingCredentials({ value }))
}
