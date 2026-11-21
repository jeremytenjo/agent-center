import { ArchitectureDetails } from '../../../components/ArchitectureDetails/ArchitectureDetails'
import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'

export function ArchitectureTab(props: {
  detail: FeatureDetailView
  onRefresh?: () => void
}) {
  return <ArchitectureDetails data={props.detail} onRefresh={props.onRefresh} />
}
