import type { FakeMailbox } from '../fakeMailbox/fakeMailbox'
import { fakeMessage, fakeThread } from '../fakeMailbox/fakeMailbox'

const me = 'Sam Rivera <sam@example.com>'
const morgan = 'Morgan Lee <morgan@example.com>'
export const demoThreadSubject = 'Launch checklist for Friday'

/** A fictional inbox for post videos: Sam Rivera's work account. */
export function demoMailbox(): { mailbox: FakeMailbox } {
  const threadId = 'launch-checklist'
  const message = (props: { n: number; from: string; date: string; body: string }) =>
    fakeMessage({
      id: `m${props.n}`,
      threadId,
      from: props.from,
      to: props.from === me ? morgan : me,
      subject: props.n === 1 ? demoThreadSubject : `Re: ${demoThreadSubject}`,
      date: props.date,
      body: props.body,
      sent: props.from === me,
      ...(props.n === 3 ? { cc: 'Riley Chen <riley@example.com>' } : {}),
    })
  const quote = (who: string, text: string) =>
    `\n\nOn Thu, Dec 17, 2026 at 9:12 AM ${who} wrote:\n${text
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n')}\n> \n> > Earlier replies in this thread\n> > are quoted here as well.`
  return {
    mailbox: {
      work: {
        account: {
          id: 'work',
          label: 'Sam Rivera',
          email: 'sam@example.com',
          mode: 'oauth',
          connectedAt: '2026-12-01T10:00:00.000Z',
        },
        threads: [
          fakeThread({
            id: threadId,
            subject: demoThreadSubject,
            unread: true,
            messages: [
              message({
                n: 1,
                from: morgan,
                date: 'Thu, 17 Dec 2026 09:12:00 -0500',
                body: 'Hey Sam, can you check the launch checklist before Friday? I moved the release notes to the shared folder.',
              }),
              message({
                n: 2,
                from: me,
                date: 'Thu, 17 Dec 2026 09:40:00 -0500',
                body: `On it. I'll go through it after standup.${quote('Morgan Lee', 'Hey Sam, can you check the launch checklist before Friday?')}`,
              }),
              message({
                n: 3,
                from: morgan,
                date: 'Thu, 17 Dec 2026 13:05:00 -0500',
                body: `Thanks! One more thing: the screenshots in section 3 are from the old build.${quote('Sam Rivera', "On it. I'll go through it after standup.")}`,
              }),
              message({
                n: 4,
                from: morgan,
                date: 'Thu, 17 Dec 2026 13:07:00 -0500',
                body: 'Riley can retake them this afternoon if that helps.',
              }),
              message({
                n: 5,
                from: me,
                date: 'Thu, 17 Dec 2026 15:30:00 -0500',
                body: `Checklist looks good. I flagged two links that still point to staging.${quote('Morgan Lee', 'Riley can retake them this afternoon if that helps.')}`,
              }),
              message({
                n: 6,
                from: morgan,
                date: 'Fri, 18 Dec 2026 08:55:00 -0500',
                body: `Fixed both links. Are we good to ship at noon?${quote('Sam Rivera', 'Checklist looks good. I flagged two links that still point to staging.')}`,
              }),
            ],
          }),
          fakeThread({
            id: 'design-review',
            subject: 'Sketches for review',
            messages: [
              fakeMessage({
                id: 'd1',
                threadId: 'design-review',
                from: 'Riley Chen <riley@example.com>',
                to: me,
                subject: 'Sketches for review',
                date: 'Wed, 16 Dec 2026 16:20:00 -0500',
                body: 'I added a few ideas for the onboarding screens.',
              }),
            ],
          }),
          fakeThread({
            id: 'friday-checkin',
            subject: 'Friday check-in',
            messages: [
              fakeMessage({
                id: 'f1',
                threadId: 'friday-checkin',
                from: 'Alex Kim <alex@example.com>',
                to: me,
                subject: 'Friday check-in',
                date: 'Tue, 15 Dec 2026 11:00:00 -0500',
                body: 'Thanks, see you then!',
              }),
            ],
          }),
        ],
      },
      personal: {
        account: {
          id: 'personal',
          label: 'Sam (personal)',
          email: 'sam.rivera@example.net',
          mode: 'oauth',
          connectedAt: '2026-12-02T10:00:00.000Z',
        },
        threads: [
          fakeThread({
            id: 'climbing-saturday',
            subject: 'Climbing on Saturday?',
            unread: true,
            messages: [
              fakeMessage({
                id: 'p1',
                threadId: 'climbing-saturday',
                from: 'Jordan Park <jordan@example.net>',
                to: 'Sam Rivera <sam.rivera@example.net>',
                subject: 'Climbing on Saturday?',
                date: 'Sat, 19 Dec 2026 08:10:00 -0500',
                body: 'The gym opens at 9. Want to meet there at 10?',
              }),
            ],
          }),
          fakeThread({
            id: 'dinner-plans',
            subject: 'Dinner next week',
            messages: [
              fakeMessage({
                id: 'p2',
                threadId: 'dinner-plans',
                from: 'Casey Morgan <casey@example.net>',
                to: 'Sam Rivera <sam.rivera@example.net>',
                subject: 'Dinner next week',
                date: 'Thu, 17 Dec 2026 19:30:00 -0500',
                body: 'Thursday works for us. I will book the table.',
              }),
            ],
          }),
        ],
      },
    },
  }
}
