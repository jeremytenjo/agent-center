import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

/** A Chromium-family browser whose cookie store Agent Center can read on macOS. */
export type CookieBrowser = {
  id: string
  name: string
  bundleId: string
  appName: string
  /** Keychain service that holds the cookie encryption password. */
  keychainService: string
  /** User data directory relative to ~/Library/Application Support. */
  userDataDir: string
}

export const cookieBrowsers: CookieBrowser[] = [
  {
    id: 'chrome',
    name: 'Google Chrome',
    bundleId: 'com.google.Chrome',
    appName: 'Google Chrome.app',
    keychainService: 'Chrome Safe Storage',
    userDataDir: 'Google/Chrome',
  },
  {
    id: 'arc',
    name: 'Arc',
    bundleId: 'company.thebrowser.Browser',
    appName: 'Arc.app',
    keychainService: 'Arc Safe Storage',
    userDataDir: 'Arc/User Data',
  },
  {
    id: 'brave',
    name: 'Brave',
    bundleId: 'com.brave.Browser',
    appName: 'Brave Browser.app',
    keychainService: 'Brave Safe Storage',
    userDataDir: 'BraveSoftware/Brave-Browser',
  },
  {
    id: 'edge',
    name: 'Microsoft Edge',
    bundleId: 'com.microsoft.edgemac',
    appName: 'Microsoft Edge.app',
    keychainService: 'Microsoft Edge Safe Storage',
    userDataDir: 'Microsoft Edge',
  },
  {
    id: 'chromium',
    name: 'Chromium',
    bundleId: 'org.chromium.Chromium',
    appName: 'Chromium.app',
    keychainService: 'Chromium Safe Storage',
    userDataDir: 'Chromium',
  },
]

/** Finds the cookie database of the browser's last used profile. */
export function browserCookieDatabase(props: {
  browser: CookieBrowser
  home: string
}): { database: string | null } {
  const userData = path.join(
    props.home,
    'Library/Application Support',
    props.browser.userDataDir,
  )
  let profile = 'Default'
  try {
    const localState = JSON.parse(readFileSync(path.join(userData, 'Local State'), 'utf8'))
    const lastUsed = localState?.profile?.last_used
    if (typeof lastUsed === 'string' && lastUsed && !lastUsed.includes('/'))
      profile = lastUsed
  } catch {
    /* Use the default profile. */
  }
  const database = [
    path.join(userData, profile, 'Network', 'Cookies'),
    path.join(userData, profile, 'Cookies'),
  ].find((candidate) => existsSync(candidate))
  return { database: database ?? null }
}

/** Lists supported browsers that are installed and have a cookie store. */
export function installedCookieBrowsers(props: {
  home: string
  platform: NodeJS.Platform
}): { browsers: CookieBrowser[] } {
  if (props.platform !== 'darwin') return { browsers: [] }
  return {
    browsers: cookieBrowsers.filter(
      (browser) =>
        [
          path.join('/Applications', browser.appName),
          path.join(props.home, 'Applications', browser.appName),
        ].some((candidate) => existsSync(candidate)) &&
        browserCookieDatabase({ browser, home: props.home }).database !== null,
    ),
  }
}
