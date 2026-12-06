import type {
  ContentDiagnostic,
  ContentMetadata,
} from '../../../../../schemas/content.schema'
import type { WritingStore } from '../writingProfiles/writingProfiles'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

export function writingReferenceDiagnostics(props: {
  store: WritingStore
  path: string
  metadata: Pick<
    ContentMetadata,
    | 'writingProfile'
    | 'writingProfileVersion'
    | 'contentStrategy'
    | 'contentStrategyVersion'
  >
}) {
  const diagnostics: ContentDiagnostic[] = []
  const warning = (message: string) =>
    diagnostics.push({ path: props.path, message, severity: 'warning' })
  const featureScoped = Boolean(readBoundFeature().featureId)
  if (props.metadata.writingProfile && !featureScoped) {
    const row = props.store.database
      .prepare(`
      SELECT id FROM writing_profiles WHERE id = ? AND (project_id IS NULL OR project_id = ?)
    `)
      .get(props.metadata.writingProfile, props.store.project.projectId)
    if (!row)
      warning(
        'The referenced writing profile is unavailable in this installation or project.',
      )
    else if (
      props.metadata.writingProfileVersion &&
      !props.store.database
        .prepare(`
      SELECT 1 FROM writing_profile_versions WHERE profile_id = ? AND CAST(version AS TEXT) = ?
    `)
        .get(props.metadata.writingProfile, props.metadata.writingProfileVersion)
    )
      warning('The referenced writing profile version is unavailable.')
  } else if (!props.metadata.writingProfile && props.metadata.writingProfileVersion)
    warning('A writing profile version requires a profile identity.')
  if (props.metadata.contentStrategy) {
    const row = props.store.database
      .prepare('SELECT id FROM writing_strategies WHERE id = ?')
      .get(props.metadata.contentStrategy)
    if (!row)
      warning('The referenced content strategy is unavailable in this installation.')
    else if (
      props.metadata.contentStrategyVersion &&
      !props.store.database
        .prepare(`
      SELECT 1 FROM writing_strategy_versions WHERE strategy_id = ? AND CAST(version AS TEXT) = ?
    `)
        .get(props.metadata.contentStrategy, props.metadata.contentStrategyVersion)
    )
      warning('The referenced content strategy version is unavailable.')
  } else if (props.metadata.contentStrategyVersion)
    warning('A strategy version requires a strategy identity.')
  return { diagnostics }
}
