import { cn } from '../../../../lib/utils'
import { EmailContactAvatar } from '../EmailContactAvatar/EmailContactAvatar'
import { formatSenderName } from '../utils/emailApi/emailApi'
import { extractEmailAddress } from '../utils/messageFormatting/messageFormatting'

export type EmailAvatarPerson = { name: string; email: string }

/**
 * The people a thread's avatar shows: everyone in it except you, with the
 * latest sender first because they get the largest spot. A thread with only
 * your own messages falls back to its sender.
 */
export function threadAvatarPeople(props: {
  participants?: readonly string[]
  from: string
}): EmailAvatarPerson[] {
  const toPerson = (raw: string): EmailAvatarPerson => ({
    name: formatSenderName({ from: raw }).name,
    email: extractEmailAddress({ raw }).email,
  })
  const sender = toPerson(props.from)
  const others = (props.participants ?? []).map(toPerson)
  if (others.length === 0) return [sender]
  const senderIndex = others.findIndex(
    (person) => person.email && person.email === sender.email,
  )
  if (senderIndex <= 0) return others
  return [others[senderIndex]!, ...others.filter((_, index) => index !== senderIndex)]
}

// Up to three avatars sit inside one 40px circle, the way iOS Messages groups
// them. Each is smaller than the circle and placed so at least 3px of it shows
// around every avatar; the latest sender gets the largest one.
const GROUP_SLOTS: Record<2 | 3, string[]> = {
  2: ['top-1.5 left-1.25 size-5', 'top-4.5 left-4.75 size-3.75'],
  3: [
    'top-1.25 left-1.5 size-4.5',
    'top-2.75 left-5.25 size-3.5',
    'top-5.75 left-3.25 size-3',
  ],
}

/**
 * The thread's avatar: one contact for a two-person conversation, or a
 * cluster of up to three for a group, each with its photo or initials.
 */
export function EmailAvatarGroup(props: {
  accountId: string
  people: readonly EmailAvatarPerson[]
  contactPhotoEmails?: ReadonlySet<string>
  selected?: boolean
}) {
  const hasPhoto = (person: EmailAvatarPerson): boolean =>
    Boolean(person.email && props.contactPhotoEmails?.has(person.email))
  const people = props.people.slice(0, 3)
  if (people.length < 2) {
    const person = people[0] ?? { name: '', email: '' }
    return (
      <EmailContactAvatar
        accountId={props.accountId}
        name={person.name}
        email={person.email}
        hasPhoto={hasPhoto(person)}
        size='lg'
        selected={props.selected}
      />
    )
  }
  const slots = GROUP_SLOTS[people.length as 2 | 3]
  return (
    <span
      aria-hidden='true'
      className={cn(
        'relative size-10 shrink-0 rounded-full',
        props.selected ? 'bg-background/60' : 'bg-muted',
      )}
    >
      {people.map((person, index) => (
        <EmailContactAvatar
          key={`${person.email}-${index}`}
          accountId={props.accountId}
          name={person.name}
          email={person.email}
          hasPhoto={hasPhoto(person)}
          size='sm'
          selected={props.selected}
          singleInitial
          className={cn(
            'absolute text-[7px] ring-1',
            props.selected ? 'ring-accent' : 'ring-muted',
            slots[index],
          )}
        />
      ))}
    </span>
  )
}
