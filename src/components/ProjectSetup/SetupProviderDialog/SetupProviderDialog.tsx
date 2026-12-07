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
import { Button } from '../../ui/button'
import { ProviderLogo } from '../../ProviderLogo/ProviderLogo'

const providers = [
  { choice: 'openai', logo: 'openai', label: 'OpenAI' },
  { choice: 'claude', logo: 'anthropic', label: 'Claude' },
  { choice: 'deepseek', logo: 'deepseek', label: 'DeepSeek' },
  { choice: 'antigravity', logo: 'google', label: 'Antigravity' },
] as const

/** Completes the provider connection the setup chat offered as a CTA. */
export function SetupProviderDialog(props: {
  provider: SetupProviderChoice | null
  choosing?: boolean
  onChoose?: (choice: SetupProviderChoice) => void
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
    <Dialog
      open={Boolean(props.provider || props.choosing)}
      onOpenChange={props.onOpenChange}
    >
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>{props.choosing ? 'Connect an AI provider' : title}</DialogTitle>
          <DialogDescription>
            {props.choosing ? 'Choose a provider to use in this project.' : description}
          </DialogDescription>
        </DialogHeader>
        {props.choosing ? (
          <div className='grid gap-2'>
            {providers.map(({ choice, logo, label }) => (
              <Button
                key={choice}
                className='justify-start'
                variant='outline'
                onClick={() => props.onChoose?.(choice)}
              >
                <ProviderLogo provider={logo} />
                {label}
              </Button>
            ))}
          </div>
        ) : props.provider ? (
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
