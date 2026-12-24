import type {
  WritingContextInput,
  WritingRule,
} from '../../../../../../../schemas/writing.schema'
import type { readStrategy } from '../../../writingStrategies/writingStrategies'

type Strategy = ReturnType<typeof readStrategy>['strategy']

function contradicts(props: {
  restriction: NonNullable<WritingRule['position']>
  recommendation: Pick<NonNullable<WritingRule['position']>, 'dimension' | 'choice'>
}) {
  return (
    props.restriction.dimension === props.recommendation.dimension &&
    (props.restriction.stance === 'avoid'
      ? props.restriction.choice === props.recommendation.choice
      : props.restriction.choice !== props.recommendation.choice)
  )
}

/**
 * Conflicts between the strategy and the mandatory restrictions, or between
 * restrictions, and the strategy's recommendations no restriction contradicts.
 */
export function writingConflicts(props: {
  restrictions: WritingRule[]
  strategy: Strategy
  format: WritingContextInput['format']
}) {
  const { restrictions, strategy } = props
  const conflicts: {
    kind: 'format' | 'restriction' | 'opposing-restrictions'
    message: string
    dimension?: string
  }[] = []
  if (strategy.config.format !== props.format)
    conflicts.push({
      kind: 'format',
      message: 'The selected strategy targets a different content format.',
    })
  const positions = restrictions.flatMap((rule) => (rule.position ? [rule.position] : []))
  positions.forEach((position, index) => {
    if (
      strategy.config.recommendations.some((recommendation) =>
        contradicts({ restriction: position, recommendation }),
      )
    )
      conflicts.push({
        kind: 'restriction',
        dimension: position.dimension,
        message: `The strategy conflicts with the mandatory instruction to ${position.stance} "${position.choice}".`,
      })
    if (
      positions
        .slice(0, index)
        .some(
          (previous) =>
            previous.dimension === position.dimension &&
            (previous.stance === position.stance
              ? position.stance === 'require' && previous.choice !== position.choice
              : previous.choice === position.choice),
        )
    )
      conflicts.push({
        kind: 'opposing-restrictions',
        dimension: position.dimension,
        message: 'Mandatory writing instructions contain opposing structured choices.',
      })
  })
  const recommendations = strategy.config.recommendations.filter(
    (recommendation) =>
      !positions.some((position) =>
        contradicts({ restriction: position, recommendation }),
      ),
  )
  return { conflicts, recommendations }
}
