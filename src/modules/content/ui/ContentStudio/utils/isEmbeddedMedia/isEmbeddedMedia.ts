import { getProjectMedia } from '../../../../../../utils/project/projectMedia/projectMedia'

/** Whether Markdown can embed this attachment inline. PDFs stay plain file links. */
export function isEmbeddedMedia(props: { name: string }): boolean {
  const kind = getProjectMedia({ path: props.name }).media?.kind
  return kind === 'image' || kind === 'video' || kind === 'audio'
}
