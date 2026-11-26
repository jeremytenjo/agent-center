import { createDecipheriv, createHash, pbkdf2Sync } from 'node:crypto'

/** Derives the macOS Chromium cookie key from the browser's Keychain password. */
export function chromiumCookieKey(props: { password: string }): { key: Buffer } {
  return { key: pbkdf2Sync(props.password, 'saltysalt', 1003, 16, 'sha1') }
}

/**
 * Decrypts a macOS Chromium `encrypted_value`. Cookie databases from version 24
 * prefix the plaintext with the SHA-256 of the cookie's host key.
 */
export function decryptChromiumCookie(props: {
  encrypted: Uint8Array
  key: Buffer
  hostKey: string
  databaseVersion: number
}): { value: string | null } {
  const encrypted = Buffer.from(props.encrypted)
  if (encrypted.subarray(0, 3).toString('latin1') !== 'v10') return { value: null }
  try {
    const decipher = createDecipheriv('aes-128-cbc', props.key, Buffer.alloc(16, 0x20))
    let plain = Buffer.concat([decipher.update(encrypted.subarray(3)), decipher.final()])
    if (props.databaseVersion >= 24) {
      const hostHash = createHash('sha256').update(props.hostKey).digest()
      if (plain.subarray(0, 32).equals(hostHash)) plain = plain.subarray(32)
    }
    return { value: plain.toString('utf8') }
  } catch {
    return { value: null }
  }
}
