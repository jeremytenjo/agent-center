import { useProjectSetup } from '../../../hooks/useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../../../hooks/useSetupProvider/useSetupProvider'
import { SetupProgress } from '../SetupProgress/SetupProgress'

/** Setup status shown inside the setup assistant conversation itself. */
export function SetupConversationProgress(props: {
  canSend: boolean
  onStart: (message: string) => void
  onConnect?: () => void
}) {
  const setup = useProjectSetup()
  const provider = useSetupProvider()
  return (
    <SetupProgress
      issues={setup.issues}
      providerReady={provider.ready && !provider.loading}
      canSend={props.canSend}
      onStart={props.onStart}
      onConnect={provider.loading ? undefined : props.onConnect}
    />
  )
}
