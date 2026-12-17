import { randomBytes } from 'node:crypto'

export const PAIRING_LIFETIME_MS = 10 * 60_000

/**
 * One pairing code at a time, shown as a QR code on the Mac. It is long and
 * random, works once, and expires after ten minutes; issuing a new one
 * cancels the previous one.
 */
export function createPhonePairing(props: { now?: () => number } = {}) {
  const now = props.now ?? (() => Date.now())
  let current: { code: string; expiresAt: number } | null = null
  return {
    issue(): { code: string; expiresAt: string } {
      current = {
        code: randomBytes(24).toString('base64url'),
        expiresAt: now() + PAIRING_LIFETIME_MS,
      }
      return { code: current.code, expiresAt: new Date(current.expiresAt).toISOString() }
    },
    /** Consumes the code when it matches and has not expired. */
    redeem(input: { code: unknown }): { redeemed: boolean } {
      const pending = current
      if (!pending || typeof input.code !== 'string') return { redeemed: false }
      if (now() > pending.expiresAt) {
        current = null
        return { redeemed: false }
      }
      if (input.code !== pending.code) return { redeemed: false }
      current = null
      return { redeemed: true }
    },
    cancel(): void {
      current = null
    },
  }
}

export type PhonePairingCodes = ReturnType<typeof createPhonePairing>
