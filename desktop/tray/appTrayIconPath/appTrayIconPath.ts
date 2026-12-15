import path from 'node:path'

import { buildIdentity, type AgentCenterBuild } from '../../buildIdentity/buildIdentity'

/**
 * The menu bar icon of a build. Agent Center Preview shows its own app icon,
 * so its item is not mistaken for Agent Center's when both run.
 */
export function appTrayIconPath(props: { home: string; build: AgentCenterBuild }): {
  iconPath: string
} {
  return {
    iconPath:
      props.build === 'dev'
        ? buildIdentity(props).iconPath
        : path.join(props.home, 'public', 'agent-center-logo.png'),
  }
}
