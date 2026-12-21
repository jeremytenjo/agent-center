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

/** One avatar's place in the 40px group circle: its center and diameter, in px. */
export type EmailAvatarSlot = { x: number; y: number; size: number }

/** The group circle's diameter, in px (the row avatar's `size-10`). */
export const GROUP_AVATAR_SIZE = 40

/** Most people one thread avatar shows; larger groups show their first five. */
export const GROUP_AVATAR_MAX = 5

/**
 * Where each person sits in the group circle, the way iOS Messages groups
 * them: the latest sender gets the largest spot, the rest get smaller ones
 * around it. Every avatar stays inside the circle with padding around it
 * (`tests/emailAvatarGroup.test.ts` checks the geometry).
 */
export const GROUP_AVATAR_SLOTS: Record<2 | 3 | 4 | 5, readonly EmailAvatarSlot[]> = {
  2: [
    { x: 14.5, y: 15.5, size: 19 },
    { x: 26.5, y: 26, size: 14 },
  ],
  3: [
    { x: 15, y: 14, size: 18 },
    { x: 29, y: 19, size: 13 },
    { x: 19, y: 29, size: 12 },
  ],
  4: [
    { x: 14, y: 15, size: 16 },
    { x: 27, y: 13, size: 13 },
    { x: 28, y: 26, size: 12 },
    { x: 16, y: 28, size: 11 },
  ],
  5: [
    { x: 14, y: 14, size: 15 },
    { x: 27, y: 11, size: 11 },
    { x: 30, y: 22, size: 10 },
    { x: 22, y: 31, size: 10 },
    { x: 10, y: 26, size: 9 },
  ],
}

/**
 * The thread's avatar: one contact for a two-person conversation, or a
 * cluster of up to five for a group, each with its photo or initials.
 */
export function EmailAvatarGroup(props: {
  accountId: string
  people: readonly EmailAvatarPerson[]
  contactPhotoEmails?: ReadonlySet<string>
  selected?: boolean
}) {
  const hasPhoto = (person: EmailAvatarPerson): boolean =>
    Boolean(person.email && props.contactPhotoEmails?.has(person.email))
  const people = props.people.slice(0, GROUP_AVATAR_MAX)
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
  const slots = GROUP_AVATAR_SLOTS[people.length as 2 | 3 | 4 | 5]
  return (
    <span
      aria-hidden='true'
      data-avatar-count={people.length}
      className={cn(
        'relative size-10 shrink-0 rounded-full',
        props.selected ? 'bg-background' : 'bg-secondary',
      )}
    >
      {people.map((person, index) => {
        const slot = slots[index]!
        return (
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
              // Lighter than the circle so each person reads as their own bubble.
              'absolute bg-muted-foreground/45 text-foreground ring-1',
              props.selected ? 'ring-background' : 'ring-secondary',
            )}
            // Positions are layout data, not styling: each slot is measured.
            style={{
              left: slot.x - slot.size / 2,
              top: slot.y - slot.size / 2,
              width: slot.size,
              height: slot.size,
              fontSize: Math.max(6, Math.round(slot.size * 0.42)),
            }}
          />
        )
      })}
    </span>
  )
}
