import { createHash } from 'node:crypto'

import { resolveRepositoryRoot } from '../../repositories/featureRepository/resolveRepositoryRoot/resolveRepositoryRoot'

export type ActivityProject = { projectId: string; repositoryRoot: string }

export function activityKey(props: { parts: readonly (string | number)[] }): string {
  return createHash('sha256').update(JSON.stringify(props.parts)).digest('hex')
}

export async function resolveActivityProject(props: {
  root: string
}): Promise<{ project: ActivityProject }> {
  const { root } = await resolveRepositoryRoot({ root: props.root })
  return {
    project: {
      projectId: activityKey({ parts: ['repository-root', root] }),
      repositoryRoot: root,
    },
  }
}
