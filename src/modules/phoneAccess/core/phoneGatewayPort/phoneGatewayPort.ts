/** The loopback port served through Tailscale HTTPS. */
export const PHONE_GATEWAY_PORT = 47821

/** In automated tests the host may choose an isolated port. */
export function phoneGatewayPort(props: { env: Record<string, string | undefined> }): {
  port: number | null
} {
  if (props.env.AGENT_CENTER_TEST !== '1') return { port: PHONE_GATEWAY_PORT }
  const port = Number(props.env.AGENT_CENTER_TEST_PHONE_GATEWAY_PORT)
  return { port: Number.isInteger(port) && port > 0 && port <= 65535 ? port : null }
}
