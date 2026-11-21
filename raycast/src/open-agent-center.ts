import { showHUD, showToast, Toast } from '@raycast/api'
import { openAgentCenter } from './agentCenter'

export default async function Command() {
  try {
    openAgentCenter({})
    await showHUD('Opening Agent Center…')
  } catch (error) {
    await showToast({
      style: Toast.Style.Failure,
      title: 'Could not open Agent Center',
      message: error instanceof Error ? error.message : String(error),
    })
  }
}
