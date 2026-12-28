import { StyleSettings } from './StyleSettings/StyleSettings'
import { VIDEO_STYLE_KIND } from './StyleSettings/styleSettingsKinds'

/**
 * The style the Content Agent's HyperFrames post videos follow: global across
 * projects, or a project override. Without either, the built-in default applies.
 */
export function VideoStyleSettings(props: {
  scope: 'global' | 'project'
  projectId?: string
  active?: boolean
}) {
  return <StyleSettings kind={VIDEO_STYLE_KIND} {...props} />
}
