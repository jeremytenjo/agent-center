import { useEffect, useState } from 'react'

import type { ProjectInitProgress as InitProgress } from '../../../utils/project/projectInitialization/projectInitialization'
import { desktopBridge } from '../../../utils/host/host/host'
import type { HostProject } from '../../../utils/host/host/hostProjects'

type Project = HostProject

/** Adding, opening and pinning projects, with their progress and failures. */
export function useProjectActions(props: {
  currentRoot?: string
  onCurrentProject: () => void
  reload: () => Promise<unknown>
  refreshLogos: () => Promise<unknown>
}) {
  const { reload: mutate, refreshLogos } = props
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [initProgress, setInitProgress] = useState<InitProgress | null>(null)
  const [createdProject, setCreatedProject] = useState<{
    path: string
    name: string
  } | null>(null)
  useEffect(
    () =>
      desktopBridge()?.onProjectInitProgress?.((progress) => setInitProgress(progress)),
    [],
  )
  // A folder picked without Git waits here for one click on Initialize Git.
  const [needsGit, setNeedsGit] = useState<string | null>(null)
  const addExisting = async (initGit = false): Promise<void> => {
    setBusy(true)
    setError(null)
    setInitProgress(null)
    try {
      const desktop = desktopBridge()
      const result = initGit
        ? await desktop?.initGitAndOpenProject?.()
        : await desktop?.chooseProject()
      setNeedsGit(result && result.status === 'needs-git' ? result.name : null)
      await mutate()
      void refreshLogos()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }
  const open = async (project: Project): Promise<void> => {
    // In the desktop app every project has its own window; the main process
    // focuses it when it is already open. Behind the phone gateway a project
    // is a page of its own. Otherwise this page belongs to the open project.
    if (project.href) {
      window.location.assign(project.href)
      return
    }
    const bridge = desktopBridge()
    const path = project.path
    if (!bridge || !path) {
      if (path && path === props.currentRoot) props.onCurrentProject()
      return
    }
    setBusy(true)
    setError(null)
    try {
      await bridge.openProject(path)
      setCreatedProject((current) => (current?.path === path ? null : current))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }
  const setPinned = async (project: Project): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      if (project.path)
        await desktopBridge()?.setProjectPinned(project.path, !project.pinned)
      await mutate()
      void refreshLogos()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const projectCreated = (project: { path: string; name: string }): void => {
    setCreatedProject(project)
    setError(null)
    setInitProgress(null)
    void mutate()
    void refreshLogos()
    void open({
      key: project.path,
      name: project.name,
      available: true,
      path: project.path,
    })
  }

  return {
    busy,
    error,
    initProgress,
    setInitProgress,
    createdProject,
    setCreatedProject,
    needsGit,
    setNeedsGit,
    addExisting,
    open,
    setPinned,
    projectCreated,
  }
}
