import { FlowDetails } from '../../../components/FlowDetails/FlowDetails'
import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'

export function FlowTab(props: { detail: FeatureDetailView }) {
  return <FlowDetails data={props.detail} />
}
