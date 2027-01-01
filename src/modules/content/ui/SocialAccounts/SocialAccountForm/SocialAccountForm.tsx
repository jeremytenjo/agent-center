import { SparklesIcon } from 'lucide-react'
import { Button } from '../../../../../components/ui/button'
import { Field, FieldDescription, FieldLabel } from '../../../../../components/ui/field'
import { Input } from '../../../../../components/ui/input'
import type {
  SocialPlatform,
  SocialPlatformApi,
  SocialPlatformOAuth,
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

function OAuthAccountFields(props: {
  platform: SocialPlatform
  oauth: SocialPlatformOAuth
  secret: string
  busy: boolean
  onSecret: (value: string) => void
}) {
  const { platform, oauth, secret, busy } = props
  return (
    <div className='flex flex-col gap-3'>
      <Field>
        <FieldLabel htmlFor={`social-oauth-${platform.id}`}>
          {oauth.clientIdLabel}
        </FieldLabel>
        <Input
          id={`social-oauth-${platform.id}`}
          autoFocus
          autoComplete='off'
          spellCheck={false}
          value={secret}
          placeholder={oauth.clientIdPlaceholder}
          disabled={busy}
          onChange={(event) => props.onSecret(event.target.value)}
        />
      </Field>
      <FieldDescription className='text-pretty'>{oauth.clientIdHint}</FieldDescription>
    </div>
  )
}

function BrowserAccountFields(props: {
  platform: SocialPlatform
  username: string
  profileUrl: string
  busy: boolean
  onUsername: (value: string) => void
  onProfileUrl: (value: string) => void
}) {
  const { platform, username, profileUrl, busy } = props
  return (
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
  channelsText?: string
  busy: boolean
  onMode: (value: 'api' | 'browser') => void
  onUsername: (value: string) => void
  onProfileUrl: (value: string) => void
  onSecret: (value: string) => void
  onChannelsText?: (value: string) => void
  onSave: () => void
  onAutoSetup?: () => void
  onCancel: () => void
}) {
  const { platform, mode, username, profileUrl, secret, busy } = props
  const api = platform.api
  const oauth = platform.oauth
  const supportsApi = Boolean(api || oauth)
  const isApi = mode === 'api' && supportsApi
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
      {supportsApi && (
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
      ) : isApi && oauth ? (
        <OAuthAccountFields
          platform={platform}
          oauth={oauth}
          secret={secret}
          busy={busy}
          onSecret={props.onSecret}
        />
      ) : (
        <BrowserAccountFields
          platform={platform}
          username={username}
          profileUrl={profileUrl}
          busy={busy}
          onUsername={props.onUsername}
          onProfileUrl={props.onProfileUrl}
        />
      )}
      {platform.supportsChannels && props.onChannelsText && (
        <Field>
          <FieldLabel htmlFor={`social-channels-${platform.id}`}>
            {platform.channelsLabel ?? 'Channels'}
          </FieldLabel>
          <Input
            id={`social-channels-${platform.id}`}
            value={props.channelsText ?? ''}
            placeholder={platform.channelsPlaceholder}
            disabled={busy}
            onChange={(event) => props.onChannelsText?.(event.target.value)}
          />
          <FieldDescription className='text-pretty'>
            Comma-separated list of channels posts should go to (you can edit this
            anytime).
          </FieldDescription>
        </Field>
      )}
      <div className='flex flex-wrap items-center gap-2'>
        <Button type='submit' size='sm' disabled={busy || !canSave}>
          {busy
            ? 'Saving…'
            : isApi && oauth
              ? 'Connect in browser'
              : isApi
                ? 'Connect API account'
                : 'Add account'}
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
