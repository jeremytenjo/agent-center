import { execFileSync } from 'node:child_process'

/** `-` signs ad hoc. */
export type SigningIdentity = { identity: string; name: string | null }

const adHoc: SigningIdentity = { identity: '-', name: null }

/**
 * The first Apple Development identity in `security find-identity -v -p
 * codesigning` output, or null. Its SHA-1 names it unambiguously to codesign.
 */
export function parseSigningIdentity(output: string): SigningIdentity | null {
  for (const line of output.split('\n')) {
    const match = /^\s*\d+\)\s+([0-9A-F]{40})\s+"(Apple Development: [^"]+)"/.exec(line)
    if (match) return { identity: match[1], name: match[2] }
  }
  return null
}

/**
 * The identity the app bundle is signed with.
 *
 * macOS ties Accessibility and Screen Recording grants to a bundle's designated
 * requirement. An ad hoc signature's requirement is its exact code hash, so
 * every rebuilt bundle (new icon, new Electron) silently loses its grants while
 * System Settings still shows them on. A certificate's requirement names the
 * bundle id and certificate instead, so grants survive rebuilds. Uses
 * `AGENT_CENTER_CODESIGN_IDENTITY` when set (`-` forces ad hoc), else the first
 * Apple Development certificate in the keychain, else ad hoc. Test runs always
 * sign ad hoc so they never touch the keychain.
 */
export function resolveSigningIdentity(
  env: NodeJS.ProcessEnv = process.env,
): SigningIdentity {
  const override = env.AGENT_CENTER_CODESIGN_IDENTITY?.trim()
  if (override) return override === '-' ? adHoc : { identity: override, name: override }
  if (env.AGENT_CENTER_TEST === '1') return adHoc
  try {
    const output = execFileSync(
      'security',
      ['find-identity', '-v', '-p', 'codesigning'],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    )
    return parseSigningIdentity(output) ?? adHoc
  } catch {
    return adHoc
  }
}
