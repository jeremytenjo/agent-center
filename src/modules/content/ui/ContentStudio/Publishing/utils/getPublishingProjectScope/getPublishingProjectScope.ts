import type { PublishingCatalog } from '../../publishingApi'

export function getPublishingProjectScope(props: {
  scope: string
  global?: boolean
  catalog?: PublishingCatalog
  accountAdapter: string
  ownership: 'personal' | 'project'
}) {
  const current = props.catalog?.currentProjectId
  const projectId =
    props.scope === 'current' || props.scope === 'all'
      ? props.global
        ? undefined
        : current
      : props.scope
  const options = [
    ...(!props.global ? [{ value: 'current', label: 'Current project' }] : []),
    { value: 'all', label: 'All projects' },
    ...(props.catalog?.projects
      .filter((item) => props.global || item.projectId !== current)
      .map((item) => ({ value: item.projectId, label: item.name })) ?? []),
  ]
  const accountDestination = props.catalog?.destinations.find(
    (item) => item.id === props.accountAdapter,
  )
  const projectAccount =
    props.ownership === 'project' ||
    (accountDestination?.accountTarget && accountDestination.accountTargetScope !== 'any')
  const needsProject = Boolean(props.global && !projectId && projectAccount)
  return { projectId, options, accountDestination, needsProject }
}
