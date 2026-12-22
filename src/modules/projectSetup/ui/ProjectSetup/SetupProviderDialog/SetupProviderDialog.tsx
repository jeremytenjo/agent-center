import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@agent-center/components/ui/dialog'
import {
  SetupProviderConnect,
  type SetupProviderChoice,
} from '../SetupProviderConnect/SetupProviderConnect'
import {
  ProviderSetupSteps,
  providerConnectDescription,
} from '../ProviderSetupSteps/ProviderSetupSteps'
import { useProviderScope } from '@agent-center/modules/providers/lib/useProviderScope/useProviderScope'
import { useProviderOwner } from '@agent-center/modules/providers/lib/useProviderOwner/useProviderOwner'
import type { QuestionAnswerRecord } from '@agent-center/schemas/agentType.schema'

const titles: Record<SetupProviderChoice, string> = {
  openai: 'Connect OpenAI',
  claude: 'Connect Claude',
  deepseek: 'Connect DeepSeek',
  antigravity: 'Connect Antigravity',
}

/**
 * Connects a provider in a dialog: one named provider (AI providers settings),
 * or the same steps the setup conversation asks when `choosing`.
 */
export function SetupProviderDialog(props: {
  provider: SetupProviderChoice | null
  choosing?: boolean
  onOpenChange: (open: boolean) => void
  onChanged: () => void
  onConnected: (answers?: QuestionAnswerRecord[], provider?: SetupProviderChoice) => void
}) {
  const { scope } = useProviderScope()
  const { owner, target, shared } = useProviderOwner()
  const chooseDescription =
    scope === 'project' && shared
      ? 'Connect once and every project on the Agent Center accounts can use it. To give this project its own provider, change it in General settings.'
      : scope === 'global'
        ? 'Choose a provider for Agent Center.'
        : 'Choose a provider to use in this project.'
  return (
    <Dialog
      open={Boolean(props.provider || props.choosing)}
      onOpenChange={props.onOpenChange}
    >
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>
            {props.choosing || !props.provider
              ? 'Connect an AI provider'
              : titles[props.provider]}
          </DialogTitle>
          <DialogDescription>
            {props.choosing || !props.provider
              ? chooseDescription
              : providerConnectDescription({ provider: props.provider, owner, target })}
          </DialogDescription>
        </DialogHeader>
        {props.choosing ? (
          <ProviderSetupSteps
            autoFocus
            onChanged={props.onChanged}
            onConnected={(provider, answers) => props.onConnected(answers, provider)}
          />
        ) : props.provider ? (
          <SetupProviderConnect
            key={props.provider}
            provider={props.provider}
            owner={owner}
            onChanged={props.onChanged}
            onConnected={() => props.onConnected()}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
