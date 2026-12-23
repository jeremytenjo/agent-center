import { FlowDetails } from '../../../../components/plan/FlowDetails/FlowDetails'
import type { FeatureDetailView } from '../../../../core/presentation/buildFeatureViews/buildFeatureViews'

export function FlowTab(props: { detail: FeatureDetailView }) {
  return <FlowDetails data={props.detail} />
}
