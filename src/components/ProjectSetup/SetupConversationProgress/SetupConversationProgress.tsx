import { useProjectSetup } from '../../../hooks/useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../../../hooks/useSetupProvider/useSetupProvider'
import { SetupProgress } from '../SetupProgress/SetupProgress'

/** Setup status shown inside the setup assistant conversation itself. */
export function SetupConversationProgress(props: {
  canSend: boolean
  onStart: (message: string) => void
}) {
  const setup = useProjectSetup()
  const provider = useSetupProvider()
  return (
    <div className='shrink-0 border-b border-border pb-3'>
      <SetupProgress
        issues={setup.issues}
        providerReady={provider.ready && !provider.loading}
        canSend={props.canSend}
        onStart={props.onStart}
      />
    </div>
  )
}
