import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../fixtures/launchApp/launchApp'

type Bridge = {
  gmailStatus: () => Promise<{
    connected: boolean
    mode?: string
    cli?: string
    detectedClis: { cli: string }[]
  }>
  connectGmailCli: (input: unknown) => Promise<{ connected: boolean; cli?: string }>
  testGmail: () => Promise<{ ok: boolean; email: string }>
  disconnectGmail: () => Promise<{ connected: boolean }>
}

/**
 * The Personal Assistant's Gmail connection through the desktop host. No page
 * shows the Gmail card today, so the test calls the same bridge it uses. A
 * fake `security` comes first on PATH, so the Keychain is never touched.
 */
test.describe('Gmail connection', () => {
  test.skip(process.platform !== 'darwin', 'Gmail connections use the macOS Keychain.')
  let launched: LaunchedApp
  let bin: string
  let securityLog: string

  test.beforeAll(async () => {
    bin = join(tmpdir(), `agent-center-gmail-${process.pid}-${Date.now()}`)
    securityLog = join(bin, 'security.log')
    await mkdir(bin, { recursive: true })
    await writeFile(
      join(bin, 'security'),
      `#!/bin/sh\necho "$*" >> '${securityLog}'\ncase "$1" in find-*) echo 'The specified item could not be found in the keychain.' >&2; exit 44;; esac\nexit 0\n`,
    )
    await writeFile(join(bin, 'gog'), '#!/bin/sh\nexit 0\n')
    await Promise.all(['security', 'gog'].map((name) => chmod(join(bin, name), 0o755)))
    launched = (await launchApp({ env: { PATH: `${bin}:${process.env.PATH ?? ''}` } }))
      .launched
  })

  test.afterAll(async () => {
    await launched?.close()
    await rm(bin, { recursive: true, force: true })
  })

  const call = <T>(method: keyof Bridge, input?: unknown): Promise<T> =>
    launched.window.evaluate(
      ([name, value]) => {
        const bridge = (window as unknown as { agentCenterDesktop: Bridge })
          .agentCenterDesktop
        return (bridge[name as keyof Bridge] as (input?: unknown) => Promise<unknown>)(
          value,
        )
      },
      [method, input] as const,
    ) as Promise<T>

  test('connects a local CLI, tests it, and disconnects through the Keychain', async () => {
    const before = await call<Awaited<ReturnType<Bridge['gmailStatus']>>>('gmailStatus')
    expect(before.connected).toBe(false)
    expect(before.detectedClis.map((item) => item.cli)).toContain('gog')

    const connected = await call<{ connected: boolean; cli: string }>('connectGmailCli', {
      cli: 'gog',
      binaryPath: join(bin, 'gog'),
      account: 'e2e@example.com',
    })
    expect(connected).toMatchObject({ connected: true, cli: 'gog' })
    expect(await call('gmailStatus')).toMatchObject({
      connected: true,
      mode: 'cli',
      cli: 'gog',
    })
    expect(await call('testGmail')).toEqual({ ok: true, email: 'e2e@example.com' })

    expect(await call('disconnectGmail')).toEqual({ connected: false })
    expect(await call('gmailStatus')).toMatchObject({ connected: false })
    expect(await readFile(securityLog, 'utf8')).toContain(
      'delete-generic-password -s Agent Center Personal Gmail -a default',
    )
  })

  test('refuses input the route does not accept', async () => {
    await expect(call('connectGmailCli', { cli: 'outlook' })).rejects.toThrow()
    expect(await call('gmailStatus')).toMatchObject({ connected: false })
  })
})
