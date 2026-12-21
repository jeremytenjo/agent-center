export type CodexTurnState = {
  call: (method: string, params: unknown) => Promise<any>
  turnId?: string
  turnStart?: Promise<void>
}

/** Track the current turn even when a notification precedes the start response. */
export function startCodexTurn(props: {
  client: CodexTurnState
  params: unknown
}): Promise<void> {
  const { client, params } = props
  client.turnId = undefined
  const started = client.call('turn/start', params).then(
    (result) => {
      // A completed turn (or a newer start) must not restore an old ID.
      if (client.turnStart === started && typeof result?.turn?.id === 'string')
        client.turnId = result.turn.id
    },
    (error) => {
      if (client.turnStart === started) {
        client.turnStart = undefined
        client.turnId = undefined
      }
      throw error
    },
  )
  client.turnStart = started
  return started
}

export function observeCodexTurn(props: {
  client: CodexTurnState
  method?: string
  turnId?: unknown
}): void {
  const { client, method, turnId } = props
  if (method === 'turn/started' && client.turnStart && typeof turnId === 'string') {
    client.turnId = turnId
  } else if (method === 'turn/completed') {
    client.turnId = undefined
    client.turnStart = undefined
  }
}
