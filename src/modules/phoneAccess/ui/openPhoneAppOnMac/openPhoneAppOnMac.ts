import {
  phonePairingSchema,
  type PhonePairing,
} from '../../core/phoneAccessSettings/phoneAccessSettings'
import { desktopBridge } from '../../../../utils/host/host/host'

/**
 * Opens the phone app in the Mac's browser with a one-time pairing link, so
 * the browser is paired like a phone. Reuses `pairing` while it is still valid.
 * Throws when phone access is off or Tailscale is not connected.
 */
export async function openPhoneAppOnMac(
  props: { pairing?: PhonePairing | null } = {},
): Promise<{ pairing: PhonePairing }> {
  const bridge = desktopBridge()
  if (!bridge?.pairPhone)
    throw new Error('Phone access is only available in the desktop app.')
  const reusable =
    props.pairing && Date.now() < Date.parse(props.pairing.expiresAt)
      ? props.pairing
      : null
  const pairing = reusable ?? phonePairingSchema.parse(await bridge.pairPhone())
  if (bridge.openPhoneUrl) await bridge.openPhoneUrl(pairing.url)
  else window.open(pairing.url, '_blank', 'noopener,noreferrer')
  return { pairing }
}
