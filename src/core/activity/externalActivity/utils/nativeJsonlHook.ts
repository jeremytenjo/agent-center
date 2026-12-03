import type { HookDefinition } from '../adapterContract'
import { field, homePath, object } from './nativeValues'

export function nativeJsonlHook(props: {
  file: string
  events: string[]
  async?: boolean
}): { hook: HookDefinition } {
  return {
    hook: {
      file: props.file,
      events: props.events,
      async: props.async,
      read: ({ input }) => {
        const { value } = object({ value: input })
        const { value: sessionId } = field({ value: value.session_id })
        const cwd = typeof value.cwd === 'string' ? value.cwd : undefined
        const path =
          typeof value.transcript_path === 'string' ? value.transcript_path : undefined
        if (
          !sessionId ||
          !cwd ||
          !path ||
          !props.events.includes(String(value.hook_event_name))
        )
          return {}
        if (value.agent_id || value.is_sidechain || value.subagent) return {}
        return {
          delivery: {
            sessionId,
            cwd,
            path: homePath({ value: path, fallback: path }).path,
          },
        }
      },
    },
  }
}
