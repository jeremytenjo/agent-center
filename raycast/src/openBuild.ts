import { showHUD, showToast, Toast } from '@raycast/api'
import { buildName, openAgentCenter, type Build } from './agentCenter'

/** Opens one build of Agent Center and reports a failure as a toast. */
export async function openBuild(props: { build: Build }) {
  const name = buildName[props.build]
  try {
    const { fast } = await openAgentCenter({ build: props.build })
    if (!fast) await showHUD(`Opening ${name}…`)
  } catch (error) {
    await showToast({
      style: Toast.Style.Failure,
      title: `Could not open ${name}`,
      message: error instanceof Error ? error.message : String(error),
    })
  }
}
