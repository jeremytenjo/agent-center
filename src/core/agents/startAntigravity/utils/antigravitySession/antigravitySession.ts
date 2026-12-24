import { z } from 'zod'
import {
  configOptions,
  sessionSchema,
  wireObject,
  type AntigravityCall,
  type AntigravitySession,
} from '../antigravityWire/antigravityWire'

export type SessionOptions = {
  sessionId?: string
  systemPrompt?: string
  mcpServers?: {
    name: string
    command: string
    args: string[]
    env: Record<string, string>
  }[]
}

/** Initializes ACP, then resumes, loads or starts a session in `cwd`. */
export async function openAntigravitySession(props: {
  call: AntigravityCall
  cwd: string
  options: SessionOptions
}): Promise<{ session: AntigravitySession }> {
  const { call, options } = props
  const initialized = z
    .object({
      protocolVersion: z.literal(1),
      agentCapabilities: z
        .object({
          sessionCapabilities: z.object({ resume: wireObject.optional() }).optional(),
        })
        .optional(),
    })
    .parse(
      await call({
        method: 'initialize',
        params: {
          protocolVersion: 1,
          clientCapabilities: {},
          clientInfo: { name: 'agent-center', title: 'Agent Center', version: '0.1.0' },
        },
        timeout: 30_000,
      }),
    )
  const resume =
    options.sessionId && initialized.agentCapabilities?.sessionCapabilities?.resume
  const raw = await call({
    method: resume
      ? 'session/resume'
      : options.sessionId
        ? 'session/load'
        : 'session/new',
    params: {
      cwd: props.cwd,
      mcpServers:
        options.mcpServers?.map((server) => ({
          name: server.name,
          command: server.command,
          args: server.args,
          env: Object.entries(server.env).map(([name, value]) => ({ name, value })),
        })) ?? [],
      ...(options.sessionId ? { sessionId: options.sessionId } : {}),
      ...(options.systemPrompt
        ? { _meta: { antigravity: { systemPrompt: { append: options.systemPrompt } } } }
        : {}),
    },
    timeout: 30_000,
  })
  return {
    session: sessionSchema.parse(
      options.sessionId
        ? { sessionId: options.sessionId, ...wireObject.parse(raw) }
        : raw,
    ),
  }
}

/** Selects the model and effort through config options when offered, else the legacy model call. */
export async function configureAntigravitySession(props: {
  call: AntigravityCall
  session: AntigravitySession
  model: string
  effort?: string
  readOnly?: boolean
}): Promise<void> {
  const { call, session } = props
  let config = configOptions.safeParse(session.configOptions).data ?? []
  const setConfig = async (option: { id: string; value: string }) => {
    const response = await call({
      method: 'session/set_config_option',
      params: { sessionId: session.sessionId, configId: option.id, value: option.value },
      timeout: 30_000,
    })
    config =
      configOptions.safeParse(wireObject.safeParse(response).data?.configOptions).data ??
      config
  }
  const modelOption = config.find((option) => option.category === 'model')
  if (modelOption?.options.some((option) => option.value === props.model)) {
    if (modelOption.currentValue !== props.model)
      await setConfig({ id: modelOption.id, value: props.model })
    const effort = config.find((option) => option.category === 'thought_level')
    if (
      effort &&
      props.effort &&
      effort.currentValue !== props.effort &&
      effort.options.some((option) => option.value === props.effort)
    )
      await setConfig({ id: effort.id, value: props.effort })
  } else if (props.model !== session.models?.currentModelId) {
    await call({
      method: 'session/set_model',
      params: { sessionId: session.sessionId, modelId: props.model },
      timeout: 30_000,
    })
  }
  if (props.readOnly)
    await call({
      method: 'session/set_mode',
      params: { sessionId: session.sessionId, modeId: 'plan' },
      timeout: 30_000,
    })
}
