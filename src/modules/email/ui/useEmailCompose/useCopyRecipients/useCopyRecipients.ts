import { useEmailDraftText } from '../../utils/useEmailDraftText/useEmailDraftText'
import { normalizeRecipientList } from '../../utils/emailRecipients/emailRecipients'

/**
 * The composer's Cc and Bcc fields, saved with the rest of the draft. `send`
 * holds the normalized lists to send, leaving out the empty ones.
 */
export function useCopyRecipients(props: { draftKey: string }) {
  const [cc, setCc] = useEmailDraftText({ key: `${props.draftKey}:cc` })
  const [bcc, setBcc] = useEmailDraftText({ key: `${props.draftKey}:bcc` })
  const list = (value: string) => normalizeRecipientList({ value }).value
  return {
    cc,
    bcc,
    setCc,
    setBcc,
    send: {
      ...(list(cc) ? { cc: list(cc) } : {}),
      ...(list(bcc) ? { bcc: list(bcc) } : {}),
    },
    clear: () => {
      setCc('')
      setBcc('')
    },
  }
}
