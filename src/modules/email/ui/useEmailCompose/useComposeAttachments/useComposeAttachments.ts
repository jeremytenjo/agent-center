import { useDraftAttachments } from '../../../../conversations/lib/useDraftAttachments/useDraftAttachments'
import { validateEmailAttachments } from '../../utils/emailAttachments/emailAttachments'

/** The composer's saved attachments, checked against Gmail's limits as files are added. */
export function useComposeAttachments(props: {
  draftKey: string
  setError: (message: string | null) => void
}) {
  const { attachments, setAttachments, ready, error } = useDraftAttachments({
    draftKey: props.draftKey,
  })
  const addAttachments = (picked: File[]): void => {
    if (picked.length === 0 || !ready) return
    const next = [...attachments, ...picked]
    const check = validateEmailAttachments({ files: next })
    if (!check.ok) {
      props.setError(check.message)
      return
    }
    props.setError(null)
    setAttachments(next)
  }
  const removeAttachment = (index: number): void => {
    setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))
    props.setError(null)
  }
  return {
    attachments,
    setAttachments,
    attachmentsReady: ready,
    attachmentError: error,
    addAttachments,
    removeAttachment,
  }
}
