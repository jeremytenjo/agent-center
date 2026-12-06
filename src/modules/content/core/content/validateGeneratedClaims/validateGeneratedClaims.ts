import type {
  ClaimStatus,
  GenerationFact,
  GenerationOutput,
} from '../../../../../schemas/contentGeneration.schema'

const releaseLanguage =
  /\b(released|shipped|launched|live in production|generally available|publicly available|available (?:now|today|to (?:all |our )?(?:users|customers)))\b/i
const deploymentLanguage =
  /\b(deployed|deployment (?:completed|succeeded)|running in production)\b/i
const documentedStages = [
  {
    pattern: /\b(?:verified|verification|tests? pass(?:ed)?)\b/gi,
    kinds: ['verification', 'task-verified', 'tests passed'],
  },
  { pattern: /\b(?:approved|approval)\b/gi, kinds: ['approval', 'approved'] },
  { pattern: /\b(?:merged|merge complete)\b/gi, kinds: ['merge', 'merged'] },
]

function asserts(props: { text: string; pattern: RegExp }) {
  const pattern = new RegExp(props.pattern.source, 'gi')
  const hasAssertion = [...props.text.matchAll(pattern)].some((match) => {
    const prefix = props.text.slice(Math.max(0, match.index - 60), match.index)
    return !/\b(?:not(?: yet)?(?: been)?|never|no(?: recorded| public| verified| confirmed)?)\s*$/i.test(
      prefix,
    )
  })
  return { hasAssertion }
}
export function inspectReleaseAssertions(props: { text: string }) {
  return {
    release: asserts({ text: props.text, pattern: releaseLanguage }).hasAssertion,
    deployment: asserts({ text: props.text, pattern: deploymentLanguage }).hasAssertion,
  }
}
const numeric =
  /(?<![\p{L}\d])[-+]?\d+(?:[.,]\d+)*(?:\s?(?:%|ms\b|seconds?\b|minutes?\b|hours?\b|[KMG]B\b|×|x\b))?/giu
const revision = /\b[0-9a-f]{40}(?:[0-9a-f]{24})?\b/gi

function normalize(props: { text: string }) {
  return {
    text: props.text
      .replaceAll(/[#*_~`]/g, '')
      .replaceAll(/\s+/g, ' ')
      .trim()
      .toLowerCase(),
  }
}

export function validateGeneratedClaims(props: {
  output: GenerationOutput
  facts: GenerationFact[]
}) {
  const sources = new Map(props.facts.map((fact) => [fact.id, fact]))
  const validate = (claim: {
    text: string
    kind: GenerationOutput['blocks'][number]['kind']
    citations: { source: string; quote?: string }[]
  }): {
    status: ClaimStatus
    reason: string
    sources: string[]
    citations: { source: string; quote?: string }[]
    text: string
  } => {
    const refs = claim.citations.map((citation) => citation.source)
    const report = (status: ClaimStatus, reason: string) => ({
      status,
      reason,
      sources: refs,
      citations: claim.citations,
      text: claim.text,
    })
    const matched = claim.citations.flatMap((citation) => {
      const fact = sources.get(citation.source)
      if (!fact || (citation.quote && !fact.text.includes(citation.quote))) return []
      return [fact]
    })
    if (matched.length !== refs.length)
      return report(
        'unsupported',
        'A source reference or quotation could not be matched.',
      )
    const assertions = inspectReleaseAssertions({ text: claim.text })
    if (assertions.deployment && !matched.some((fact) => fact.kind === 'deployment'))
      return report('unsupported', 'Deployment needs its own evidence.')
    if (assertions.release && !matched.some((fact) => fact.kind === 'release'))
      return report('unsupported', 'Public availability requires release evidence.')
    const joined = matched
      .filter((fact) => fact.kind !== 'editorial')
      .map((fact) => fact.text)
      .join('\n')
    const knownNumbers = new Set(
      joined
        .toLowerCase()
        .match(numeric)
        ?.map((value) => value.replaceAll(/\s+/g, '')) ?? [],
    )
    const shas = claim.text.match(revision) ?? []
    if (shas.some((sha) => !joined.toLowerCase().includes(sha.toLowerCase())))
      return report('unsupported', 'A Git identifier is absent from the cited evidence.')
    const numbers = claim.text.replaceAll(revision, '').toLowerCase().match(numeric) ?? []
    if (numbers.some((number) => !knownNumbers.has(number.replaceAll(/\s+/g, ''))))
      return report(
        knownNumbers.size ? 'contradictory' : 'unsupported',
        'A numerical value or unit does not match the cited evidence.',
      )
    const unsupportedStage = documentedStages.some(
      (stage) =>
        asserts({ text: claim.text, pattern: stage.pattern }).hasAssertion &&
        !matched.some(
          (fact) =>
            (fact.kind === 'milestone' ||
              ['approved', 'verified'].includes(fact.provenance)) &&
            stage.kinds.some((kind) => fact.text.toLowerCase().includes(kind)),
        ),
    )
    if (unsupportedStage)
      return report(
        'unsupported',
        'Approval, verification, and merge claims require corresponding records.',
      )
    if (!refs.length) {
      if (claim.kind === 'factual')
        return report('unsupported', 'This factual block has no source.')
      return report(
        'human-review',
        'Review this editorial text for implicit factual claims.',
      )
    }
    if (
      claim.kind === 'inference' ||
      matched.every((fact) =>
        ['inferred', 'proposed', 'explicit-request'].includes(fact.provenance),
      )
    )
      return report(
        'inferred',
        'Evidence supports an interpretation or proposal. Review how it is qualified.',
      )
    const text = normalize({ text: claim.text }).text
    if (
      matched.some(
        (fact) =>
          ['verified', 'approved'].includes(fact.provenance) &&
          fact.completeness !== 'partial' &&
          fact.text.split('\n').some((line) => normalize({ text: line }).text === text),
      )
    )
      return report('supported', 'Matches a recorded approved or verified statement.')
    return report(
      'human-review',
      'Source references match. Review whether they support the full wording.',
    )
  }
  const claims = [
    validate({
      text: props.output.title,
      kind: 'editorial',
      citations: props.output.titleCitations.map((source) => ({ source })),
    }),
    ...props.output.blocks.map((block) =>
      validate({ text: block.markdown, kind: block.kind, citations: block.citations }),
    ),
  ]
  return { claims, requiresReview: claims.some((claim) => claim.status !== 'supported') }
}
