import { desktopBridge } from '../../../../../utils/host/host/host'

/**
 * Starts a Personal Assistant conversation about this project's HQ, or one
 * page of it, in the Projects window where the global assistant lives.
 */
export async function askPersonalAssistant(props: {
  pageId?: string
  pageTitle?: string
}): Promise<{ conversationId: string }> {
  const ask = desktopBridge()?.askPersonalAssistant
  if (!ask) throw new Error('Asking the Personal Assistant needs the Agent Center app.')
  return ask({
    ...(props.pageId ? { pageId: props.pageId } : {}),
    ...(props.pageTitle ? { pageTitle: props.pageTitle } : {}),
  })
}
