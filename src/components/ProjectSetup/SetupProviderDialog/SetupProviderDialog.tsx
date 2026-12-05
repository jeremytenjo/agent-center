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
import { useProviderScope } from '../../ProviderScope/ProviderScope'

/** Completes the provider connection the setup chat offered as a CTA. */
export function SetupProviderDialog(props: {
  provider: SetupProviderChoice | null
  onOpenChange: (open: boolean) => void
  onChanged: () => void
  onConnected: () => void
}) {
  const { owner, scope } = useProviderScope()
  const title =
    props.provider === 'deepseek'
      ? 'Connect DeepSeek'
      : props.provider === 'claude'
        ? 'Connect Claude'
        : props.provider === 'antigravity'
          ? 'Connect Antigravity'
          : 'Connect OpenAI'
  const description =
    props.provider === 'deepseek'
      ? `Add a DeepSeek API key for ${owner}. It stays local and is never returned to the browser.`
      : props.provider === 'claude'
        ? `Choose a signed-in Claude account or sign in to a new one. Claude becomes the ${scope === 'global' ? 'Agent Center' : 'project'} default.`
        : props.provider === 'antigravity'
          ? `Use your Antigravity CLI sign-in to load your models. Antigravity becomes the ${scope === 'global' ? 'Agent Center' : 'project'} default.`
          : `Choose a signed-in Codex account or sign in to a new one. OpenAI becomes the ${scope === 'global' ? 'Agent Center' : 'project'} default.`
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
