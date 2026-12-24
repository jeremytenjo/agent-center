import { Button } from '../../../../../components/ui/button'
import { Field, FieldLabel } from '../../../../../components/ui/field'
import { Input } from '../../../../../components/ui/input'
import type { SocialPlatform } from '../socialPlatforms/socialPlatforms'

/** Adds a computer-use account to a platform by its username and optional profile URL. */
export function SocialAccountForm(props: {
  platform: SocialPlatform
  username: string
  profileUrl: string
  busy: boolean
  onUsername: (value: string) => void
  onProfileUrl: (value: string) => void
  onSave: () => void
  onCancel: () => void
}) {
  const { platform, username, profileUrl, busy } = props
  return (
    <form
      className='flex flex-col gap-3 rounded-lg border bg-muted/40 p-3'
      onSubmit={(event) => {
        event.preventDefault()
        props.onSave()
      }}
    >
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
      <div className='flex items-center gap-2'>
        <Button type='submit' size='sm' disabled={busy || !username.trim()}>
          {busy ? 'Saving…' : 'Add account'}
        </Button>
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
