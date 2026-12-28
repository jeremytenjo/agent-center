import { StyleSettings } from './StyleSettings/StyleSettings'
import { WRITING_STYLE_KIND } from './StyleSettings/styleSettingsKinds'

/**
 * The writing style prompt: global across projects, or a project override.
 */
export function WritingStyleSettings(props: {
  scope: 'global' | 'project'
  projectId?: string
  active?: boolean
}) {
  return <StyleSettings kind={WRITING_STYLE_KIND} {...props} />
}
