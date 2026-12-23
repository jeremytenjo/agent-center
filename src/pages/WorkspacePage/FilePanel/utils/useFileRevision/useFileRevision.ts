import { useEffect, useState } from 'react'

import {
  sameProjectRelativePath,
  WORKSPACE_PROJECT_FILE_CHANGED,
} from '../../../../../modules/workspace/lib/workspaceProjectFile/workspaceProjectFile'

/**
 * Counts the changes to one project file reported while it is open, so a media
 * preview can request the file again when an agent, terminal, or editor
 * rewrites it. Text editors reload through their own subscription.
 */
export function useFileRevision(props: { path: string }): { revision: number } {
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const onChange = (event: Event): void => {
      const paths = (event as CustomEvent<{ paths?: unknown }>).detail?.paths
      if (
        Array.isArray(paths) &&
        paths.some(
          (path) => typeof path === 'string' && sameProjectRelativePath(path, props.path),
        )
      )
        setRevision((current) => current + 1)
    }
    window.addEventListener(WORKSPACE_PROJECT_FILE_CHANGED, onChange)
    return () => window.removeEventListener(WORKSPACE_PROJECT_FILE_CHANGED, onChange)
  }, [props.path])
  return { revision }
}
