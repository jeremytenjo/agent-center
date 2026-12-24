import type { ReactNode } from 'react'
import type { BreadcrumbItem } from '../../../../../components/ui/Breadcrumbs/Breadcrumbs'
import type { useHashRoute } from '../../../../routing/useHashRoute/useHashRoute'
import { withAgentCenterParams } from '../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'

/** The title bar's breadcrumb trail for the current route. */
export function titleBarBreadcrumbs(props: {
  route: ReturnType<typeof useHashRoute>['route']
  outsideProject: boolean
  projectName?: string
  projectCrumb: ReactNode
  workspaceName: string
  workspaceCrumb: ReactNode
}): BreadcrumbItem[] {
  const { route, outsideProject, projectName, workspaceName } = props
  const items: BreadcrumbItem[] = [
    {
      label: 'Agent Center',
      ...(route.name === 'projects' ? {} : { href: withAgentCenterParams('#/projects') }),
    },
  ]
  if (!outsideProject && projectName) {
    items.push({ label: projectName, content: props.projectCrumb })
  }
  // The project home, features, and project settings all live in the workspace.
  if (
    route.name === 'home' ||
    route.name === 'workspace' ||
    route.name === 'feature' ||
    route.name === 'feature-history' ||
    route.name === 'agent-settings'
  )
    items.push({ label: workspaceName, content: props.workspaceCrumb })
  if (route.name === 'feature-history') items.push({ label: 'History' })
  if (route.name === 'agent-types') {
    items.push({ label: 'Agent Types' })
    if (route.typeId) items.push({ label: route.typeId })
  }
  if (route.name === 'personal-assistant') {
    items.push({ label: 'Personal Assistant' })
  }
  if (route.name === 'email') {
    items.push({ label: 'Email' })
  }
  if (route.name === 'browser') {
    items.push({ label: 'Browser' })
  }
  if (route.name === 'app-settings') items.push({ label: 'Settings' })
  return items
}
