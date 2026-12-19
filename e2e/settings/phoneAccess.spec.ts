import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { freePort } from '../fixtures/freePort/freePort'
import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

const ADDRESS = 'https://e2e-mac.tailnet.ts.net:8443'

/**
 * Phone access end to end: the gateway, `tailscale serve`, pairing a phone and
 * removing it. A fake Tailscale CLI and a free gateway port keep the test away
 * from the Mac's own Tailscale and the installed app's gateway.
 */
test.describe('phone access', () => {
  let launched: LaunchedApp
  let bin: string
  let tailscaleLog: string
  let port: number

  const tailscaleCalls = async () =>
    (await readFile(tailscaleLog, 'utf8').catch(() => ''))
      .split('\n')
      .filter((line) => line && line !== 'status --json')

  test.beforeAll(async () => {
    bin = join(tmpdir(), `agent-center-phone-${process.pid}-${Date.now()}`)
    tailscaleLog = join(bin, 'tailscale.log')
    await mkdir(bin, { recursive: true })
    await writeFile(
      join(bin, 'tailscale'),
      `#!/bin/sh\necho "$*" >> '${tailscaleLog}'\nif [ "$1" = status ]; then echo '{"BackendState":"Running","Self":{"DNSName":"e2e-mac.tailnet.ts.net."}}'; fi\nexit 0\n`,
    )
    await chmod(join(bin, 'tailscale'), 0o755)
    port = (await freePort()).port
    launched = (
      await launchApp({
        env: {
          AGENT_CENTER_TEST_TAILSCALE: join(bin, 'tailscale'),
          AGENT_CENTER_TEST_PHONE_GATEWAY_PORT: String(port),
        },
      })
    ).launched
    await launched.app.evaluate(({ shell }) => {
      const opened: string[] = []
      Object.assign(globalThis, { phoneOpened: opened })
      shell.openExternal = async (url: string) => {
        opened.push(url)
      }
    })
    await launched.window.evaluate(() => {
      window.location.hash = '#/settings/phone-access'
    })
  })

  test.afterAll(async () => {
    await launched?.close()
    await rm(bin, { recursive: true, force: true })
  })

  test('turning it on serves the gateway over Tailscale, and a phone pairs and is removed', async () => {
    const window = launched.window
    const toggle = window.getByRole('switch', { name: 'Phone access' })
    await expect(toggle).not.toBeChecked()

    await toggle.click()
    await expect(toggle).toBeChecked()
    await expect(window.getByText(ADDRESS, { exact: true })).toBeVisible()
    expect(await tailscaleCalls()).toEqual([
      `serve --bg --yes --https=8443 http://127.0.0.1:${port}`,
    ])

    // Open on this Mac shows the pairing code and opens its link.
    await window.getByRole('button', { name: 'Open on this Mac' }).click()
    await expect(
      window.getByRole('img', { name: 'QR code that pairs a phone' }),
    ).toBeVisible()
    let link = ''
    await expect
      .poll(async () => {
        link =
          (
            await launched.app.evaluate(
              () => (globalThis as unknown as { phoneOpened: string[] }).phoneOpened,
            )
          )[0] ?? ''
        return link
      })
      .toMatch(new RegExp(`^${ADDRESS}/#/pair/`))
    const code = link.split('#/pair/')[1]

    // The phone redeems the code at the gateway, as the phone app does.
    const gateway = `http://127.0.0.1:${port}`
    const refused = await fetch(`${gateway}/gateway/pair`, {
      method: 'POST',
      headers: { origin: gateway, 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'not-the-code', name: 'Stranger' }),
    })
    expect(refused.status).toBe(401)
    const paired = await fetch(`${gateway}/gateway/pair`, {
      method: 'POST',
      headers: { origin: gateway, 'content-type': 'application/json' },
      body: JSON.stringify({ code, name: 'E2E phone' }),
    })
    expect(paired.status).toBe(200)

    // The card notices the new phone and drops the used code.
    const phones = window
      .locator('[data-slot=card]')
      .filter({
        has: window.getByRole('heading', { name: 'Paired phones', exact: true }),
      })
    await expect(phones.getByText('E2E phone', { exact: true })).toBeVisible()
    await expect(
      window.getByRole('img', { name: 'QR code that pairs a phone' }),
    ).toHaveCount(0)

    await phones.getByRole('button', { name: 'Remove' }).click()
    await expect(phones).toHaveCount(0)

    await toggle.click()
    await expect(toggle).not.toBeChecked()
    await expect.poll(tailscaleCalls).toContain('serve --https=8443 off')
    await expect(fetch(`${gateway}/gateway/session`)).rejects.toThrow()
  })
})
