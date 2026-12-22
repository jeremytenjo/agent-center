import { ArchitectureDetails } from '@agent-center/components/plan/ArchitectureDetails/ArchitectureDetails'
import type { FeatureDetailView } from '@agent-center/core/presentation/buildFeatureViews/buildFeatureViews'

export function ArchitectureTab(props: {
  detail: FeatureDetailView
  onRefresh?: () => void
}) {
  return <ArchitectureDetails data={props.detail} onRefresh={props.onRefresh} />
}
