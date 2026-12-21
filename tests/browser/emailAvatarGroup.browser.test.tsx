import { afterEach, beforeEach, expect, test } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'

import type { EmailThreadSummary } from '../../src/schemas/email.schema'
import { EmailShellProvider } from '../../src/modules/email/ui/emailData/emailData'
import { EmailAvatarGroup } from '../../src/modules/email/ui/EmailAvatarGroup/EmailAvatarGroup'
import { EmailThreadRow } from '../../src/modules/email/ui/EmailThreadRow/EmailThreadRow'

/**
 * Group threads draw everyone in one 40px circle. These render real rows for
 * one to eight people on a desktop window and a phone-sized screen, and check
 * in the browser's own layout that every avatar sits inside the circle.
 */

beforeEach(() => {
  // The app's dark identity, so the screenshots show what people see.
  document.documentElement.classList.add('dark')
})

afterEach(async () => {
  document.documentElement.classList.remove('dark')
  await page.viewport(1280, 800)
})

const NAMES = [
  'Todd Lee',
  'Hayle Tenjo',
  'Squires, Levi (Mortgage)',
  'Laurie Day',
  'Zoe Park',
  'Mabroor Ibrahim',
  'Jenny Newton',
  'Sam Ortiz',
]

const thread = (count: number): EmailThreadSummary => {
  const participants = NAMES.slice(0, count).map(
    (name, index) => `"${name}" <person${index}@example.com>`,
  )
  return {
    id: `thread-${count}`,
    subject: `${count} ${count === 1 ? 'person' : 'people'} in this thread`,
    snippet: 'You’re all invited to the house inspection tomorrow.',
    from: participants[0]!,
    to: 'me@example.com',
    participants,
    date: 'Mon, 21 Dec 2026 10:15:00 +0000',
    messageCount: count,
    unread: count % 2 === 0,
    starred: false,
    labelIds: ['INBOX'],
  }
}

function Rows(props: { touch: boolean }) {
  return (
    <EmailShellProvider shell={{ scope: 'avatar-test', touch: props.touch }}>
      <div className='flex w-full max-w-md flex-col gap-2 bg-background p-3'>
        {[1, 2, 3, 4, 5, 6, 8].map((count) => (
          <EmailThreadRow key={count} accountId='acct' thread={thread(count)} />
        ))}
      </div>
    </EmailShellProvider>
  )
}

/** Each group avatar's people, checked against the circle they sit in. */
function measureGroups(): { count: number; worstPadding: number }[] {
  return [...document.querySelectorAll<HTMLElement>('[data-avatar-count]')].map(
    (group) => {
      const circle = group.getBoundingClientRect()
      const radius = circle.width / 2
      const cx = circle.left + radius
      const cy = circle.top + radius
      const paddings = [...group.children].map((child) => {
        const box = child.getBoundingClientRect()
        const fromCenter = Math.hypot(
          box.left + box.width / 2 - cx,
          box.top + box.height / 2 - cy,
        )
        return radius - (fromCenter + box.width / 2)
      })
      return { count: group.children.length, worstPadding: Math.min(...paddings) }
    },
  )
}

for (const screen of [
  { name: 'desktop', touch: false, width: 1280, height: 800 },
  { name: 'phone', touch: true, width: 390, height: 844 },
]) {
  test(`group avatars fit inside their circle (${screen.name})`, async () => {
    await page.viewport(screen.width, screen.height)
    const view = await render(<Rows touch={screen.touch} />)
    await expect.element(view.getByText('8 people in this thread')).toBeVisible()

    const groups = measureGroups()
    // One person keeps the single avatar; larger groups show at most five.
    expect(groups.map((group) => group.count)).toEqual([2, 3, 4, 5, 5, 5])
    for (const group of groups) expect(group.worstPadding).toBeGreaterThanOrEqual(2.5)
    // Initials skip the bracketed note and read the last-name-first name.
    expect(view.container.textContent).toContain('L')
    expect(view.container.textContent).not.toContain('S(')

    await page.screenshot({
      path: `__screenshots__/email-avatar-groups-${screen.name}.png`,
    })
  })
}

test('group avatars, enlarged for review', async () => {
  await page.viewport(1400, 260)
  const people = NAMES.map((name, index) => ({
    name,
    email: `person${index}@example.com`,
  }))
  const view = await render(
    <div className='flex items-center gap-6 bg-background p-6' style={{ zoom: 3 }}>
      {[1, 2, 3, 4, 5].map((count) => (
        <EmailAvatarGroup key={count} accountId='acct' people={people.slice(0, count)} />
      ))}
    </div>,
  )
  await expect.element(view.getByText('TL')).toBeVisible()
  await page.screenshot({ path: '__screenshots__/email-avatar-groups-enlarged.png' })
})
