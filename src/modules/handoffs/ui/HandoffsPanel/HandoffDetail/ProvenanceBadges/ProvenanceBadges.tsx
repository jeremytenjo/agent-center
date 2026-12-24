import type { HandoffArtifactProvenance } from '../../../../../../schemas/handoffView.schema'
import { Badge } from '../../../../../../components/ui/badge'

const provenanceLabels: Record<HandoffArtifactProvenance, string> = {
  agent_reported: 'Agent-reported',
  runtime_observed: 'Runtime-observed',
  repository_derived: 'Repository-derived',
  user_provided: 'User-provided',
}

export function ProvenanceBadges(props: { items: HandoffArtifactProvenance[] }) {
  return (
    <span className='inline-flex flex-wrap items-center gap-1'>
      {props.items.map((item) => (
        <Badge
          key={item}
          variant={item === 'agent_reported' ? 'outline' : 'secondary'}
          className='h-4 px-1 text-[10px] font-normal'
        >
          {provenanceLabels[item]}
        </Badge>
      ))}
    </span>
  )
}
