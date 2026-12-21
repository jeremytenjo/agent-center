import type { AgentModelConfig } from '../../../../../schemas/agentModel.schema'

export const slugify = (props: { value: string }): string =>
  props.value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'model'

export const uniqueId = (props: {
  models: AgentModelConfig[]
  candidate: string
}): string => {
  let id = props.candidate
  let suffix = 2
  while (props.models.some((model) => model.id === id)) {
    id = `${props.candidate}-${suffix}`
    suffix += 1
  }
  return id
}
