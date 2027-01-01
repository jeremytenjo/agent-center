import { SparklesIcon } from 'lucide-react'
import { Button } from '../../../../../components/ui/button'
import { Field, FieldDescription, FieldLabel } from '../../../../../components/ui/field'
import { Input } from '../../../../../components/ui/input'
import type {
  SocialPlatform,
  SocialPlatformApi,
} from '../socialPlatforms/socialPlatforms'

function ApiAccountFields(props: {
  platform: SocialPlatform
  api: SocialPlatformApi
  username: string
  secret: string
  busy: boolean
  onUsername: (value: string) => void
  onSecret: (value: string) => void
}) {
  const { platform, api, username, secret, busy } = props
  return (
    <div className='flex flex-col gap-3'>
      <div
        className={api.needsTarget ? 'grid gap-3 sm:grid-cols-2' : 'flex flex-col gap-3'}
      >
        {api.needsTarget && (
          <Field>
            <FieldLabel htmlFor={`social-target-${platform.id}`}>
              {api.targetLabel ?? 'Username / handle'}
            </FieldLabel>
            <Input
              id={`social-target-${platform.id}`}
              autoFocus
              value={username}
              placeholder={api.targetPlaceholder ?? platform.handlePlaceholder}
              disabled={busy}
              onChange={(event) => props.onUsername(event.target.value)}
            />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor={`social-secret-${platform.id}`}>
            {api.secretLabel}
          </FieldLabel>
          <Input
            id={`social-secret-${platform.id}`}
            type='password'
            autoComplete='off'
            spellCheck={false}
            autoFocus={!api.needsTarget}
            value={secret}
            placeholder={api.secretPlaceholder}
            disabled={busy}
            onChange={(event) => props.onSecret(event.target.value)}
          />
        </Field>
      </div>
      <FieldDescription className='text-pretty'>{api.secretHint}</FieldDescription>
    </div>
  )
}

/**
 * Adds a social account: either via direct API (pasted key / app password
 * stored in macOS Keychain) when supported, or by username for computer use.
 */
export function SocialAccountForm(props: {
  platform: SocialPlatform
  mode: 'api' | 'browser'
  username: string
  profileUrl: string
  secret: string
  busy: boolean
  onMode: (value: 'api' | 'browser') => void
  onUsername: (value: string) => void
  onProfileUrl: (value: string) => void
  onSecret: (value: string) => void
  onSave: () => void
  onAutoSetup?: () => void
  onCancel: () => void
}) {
  const { platform, mode, username, profileUrl, secret, busy } = props
  const api = platform.api
  const isApi = mode === 'api' && Boolean(api)
  const canSave = isApi
    ? Boolean(secret.trim()) && (!api?.needsTarget || Boolean(username.trim()))
    : Boolean(username.trim())

  return (
    <form
      className='flex flex-col gap-3 rounded-lg border bg-muted/40 p-3'
      onSubmit={(event) => {
        event.preventDefault()
        props.onSave()
      }}
    >
      {api && (
        <div className='flex flex-wrap items-center gap-1.5'>
          <Button
            type='button'
            size='xs'
            variant={isApi ? 'default' : 'outline'}
            disabled={busy}
            onClick={() => props.onMode('api')}
          >
            API (fast)
          </Button>
          <Button
            type='button'
            size='xs'
            variant={!isApi ? 'default' : 'outline'}
            disabled={busy}
            onClick={() => props.onMode('browser')}
          >
            Computer use
          </Button>
        </div>
      )}
      {isApi && api ? (
        <ApiAccountFields
          platform={platform}
          api={api}
          username={username}
          secret={secret}
          busy={busy}
          onUsername={props.onUsername}
          onSecret={props.onSecret}
        />
      ) : (
        <div className='grid gap-3 sm:grid-cols-2'>
          <Field>
            <FieldLabel htmlFor={`social-username-${platform.id}`}>
              Username / handle
            </FieldLabel>
            <Input
              id={`social-username-${platform.id}`}
              autoFocus
              value={username}
              placeholder={platform.handlePlaceholder}
              disabled={busy}
              onChange={(event) => props.onUsername(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`social-url-${platform.id}`}>
              Profile URL (optional)
            </FieldLabel>
            <Input
              id={`social-url-${platform.id}`}
              type='url'
              value={profileUrl}
              placeholder={platform.urlPlaceholder}
              disabled={busy}
              onChange={(event) => props.onProfileUrl(event.target.value)}
            />
          </Field>
        </div>
      )}
      <div className='flex flex-wrap items-center gap-2'>
        <Button type='submit' size='sm' disabled={busy || !canSave}>
          {busy ? 'Saving…' : isApi ? 'Connect API account' : 'Add account'}
        </Button>
        {isApi && props.onAutoSetup && (
          <Button
            type='button'
            size='sm'
            variant='outline'
            disabled={busy}
            onClick={props.onAutoSetup}
          >
            <SparklesIcon data-icon='inline-start' />
            Set up with Agent
          </Button>
        )}
        <Button
          type='button'
          size='sm'
          variant='ghost'
          disabled={busy}
          onClick={props.onCancel}
        >
          Cancel
        </Button>
      </div>
    </form>
  )
}
