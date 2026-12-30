import type { AgentModelConfig } from '../../../../schemas/agentModel.schema'

/**
 * Provider failures that mean the account cannot pay for more turns: no
 * credits left, a spent quota, or a plan's usage limit. A short rate limit is
 * not one of them: it clears by itself and the same model can be retried.
 */
const outOfCreditsPattern = new RegExp(
  [
    'out of credits',
    'credit balance is too low',
    'insufficient[ _](?:quota|credits?|balance|funds)',
    'exceeded your current quota',
    'quota (?:exceeded|exhausted|reached)',
    'usage limit',
    // "Rate limit reached" is a short wait, not an empty account.
    '(?<!rate )limit reached',
    'payment required',
    'billing (?:hard )?limit',
    'no credits',
    'purchase (?:more )?credits',
  ].join('|'),
  'i',
)

export function isOutOfCreditsFailure(props: {
  text: string | null | undefined
}): boolean {
  return outOfCreditsPattern.test(props.text ?? '')
}

/**
 * Model families by relative price, cheapest first. Settings carry no prices,
 * so a model's id and name decide its tier; one that matches no family sits in
 * the middle. Among models of one tier, the order in settings decides.
 */
const costTiers: RegExp[] = [
  /\b(?:haiku|flash|mini|nano|lite|small|tiny)\b|deepseek/i,
  /\bsonnet\b/i,
  /./,
  /\b(?:opus|fable|ultra|max|large|pro)\b/i,
]
const middleTier = 2

export function modelCostTier(props: {
  model: Pick<AgentModelConfig, 'id' | 'label' | 'model'>
}): number {
  const name = `${props.model.id} ${props.model.model} ${props.model.label}`.replace(
    /[-_.]/g,
    ' ',
  )
  const expensive = costTiers.length - 1
  if (costTiers[expensive].test(name)) return expensive
  const tier = costTiers.findIndex((pattern) => pattern.test(name))
  return tier === -1 ? middleTier : tier
}

/**
 * The cheapest usable model to move a conversation to once its model ran out
 * of credits. Models of a provider that already ran out share its account, so
 * they are skipped; settings order breaks ties within a price tier.
 */
export function cheapestFallbackModel(props: {
  /** Enabled, connected models that can run here, in settings order. */
  models: AgentModelConfig[]
  /** Providers whose accounts already ran out for this message. */
  excludeProviders: ReadonlySet<string>
}): AgentModelConfig | null {
  const ranked = props.models
    .map((model, index) => ({ model, index, tier: modelCostTier({ model }) }))
    .filter(
      ({ model }) => model.enabled && !props.excludeProviders.has(model.providerName),
    )
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
  return ranked[0]?.model ?? null
}

/**
 * The first usable model in an agent type's fallback list, in the person's
 * order. Models of a provider that already ran out for this message share its
 * account, so they are skipped, as are models that cannot run here.
 */
export function listedFallbackModel(props: {
  fallbacks: { modelId: string; effort: string }[]
  /** Enabled, connected models that can run here. */
  models: AgentModelConfig[]
  excludeProviders: ReadonlySet<string>
}): { model: AgentModelConfig; effort: string } | null {
  for (const entry of props.fallbacks) {
    const model = props.models.find((candidate) => candidate.id === entry.modelId)
    if (model?.enabled && !props.excludeProviders.has(model.providerName))
      return { model, effort: fallbackEffort({ model, effort: entry.effort }) }
  }
  return null
}

/** The conversation's effort when the new model supports it, else the model's own default. */
export function fallbackEffort(props: {
  model: AgentModelConfig
  effort: string
}): string {
  const efforts = props.model.efforts?.length
    ? props.model.efforts
    : ['low', 'medium', 'high']
  if (efforts.includes(props.effort)) return props.effort
  if (props.model.defaultEffort && efforts.includes(props.model.defaultEffort))
    return props.model.defaultEffort
  return efforts[0]
}
