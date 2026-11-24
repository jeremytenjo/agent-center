import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog'
import {
  SetupProviderConnect,
  type SetupProviderChoice,
} from '../SetupProviderConnect/SetupProviderConnect'

/** Completes the provider connection the setup chat offered as a CTA. */
export function SetupProviderDialog(props: {
  provider: SetupProviderChoice | null
  onOpenChange: (open: boolean) => void
  onChanged: () => void
  onConnected: () => void
}) {
  const title = props.provider === 'deepseek' ? 'Connect DeepSeek' : 'Connect OpenAI'
  const description =
    props.provider === 'deepseek'
      ? 'Add a DeepSeek API key for this project. It stays local and is never returned to the browser.'
      : 'Sign in with Codex for this project. The chosen model becomes the project default.'
  return (
    <Dialog open={props.provider !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {props.provider ? (
          <SetupProviderConnect
            key={props.provider}
            provider={props.provider}
            onChanged={props.onChanged}
            onConnected={props.onConnected}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
