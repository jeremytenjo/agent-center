import { FlowDetails } from '@agent-center/components/FlowDetails/FlowDetails'
import type { FeatureDetailView } from '@agent-center/core/presentation/buildFeatureViews/buildFeatureViews'

export function FlowTab(props: { detail: FeatureDetailView }) {
  return <FlowDetails data={props.detail} />
}
