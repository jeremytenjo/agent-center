import {
  failRunningStep,
  updateInitSteps,
  type ProjectInitProgress,
  type ProjectInitStep,
} from '../../src/utils/project/projectInitialization/projectInitialization'

/**
 * Tracks the steps of adding or creating a project and sends the whole list
 * after every change, so the Projects page can show progress while the
 * project initializes.
 */
export function createProjectInitTracker(props: {
  flow: ProjectInitProgress['flow']
  projectName: string
  steps: Omit<ProjectInitStep, 'status'>[]
  send: (progress: ProjectInitProgress) => void
}) {
  let steps: ProjectInitStep[] = props.steps.map((step) => ({
    ...step,
    status: 'pending',
  }))
  const send = (extra: { finished?: boolean; error?: string } = {}) =>
    props.send({
      flow: props.flow,
      projectName: props.projectName,
      steps,
      finished: extra.finished ?? false,
      ...(extra.error ? { error: extra.error } : {}),
    })
  const finishRunning = () =>
    steps.map((step) =>
      step.status === 'running' ? { ...step, status: 'done' as const } : step,
    )
  send()
  return {
    /** Finish the running step and start `id`. */
    start(id: string) {
      steps = finishRunning().map((step) =>
        step.id === id ? { ...step, status: 'running' as const } : step,
      )
      send()
    },
    /** Replace steps by id with results reported elsewhere (the project server). */
    update(updates: ProjectInitStep[]) {
      steps = updateInitSteps({ steps, updates }).steps
      send()
    },
    finish() {
      steps = finishRunning()
      send({ finished: true })
    },
    fail(error: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      steps = failRunningStep({ steps, error: message }).steps
      send({ finished: true, error: message })
    },
  }
}

export type ProjectInit = ReturnType<typeof createProjectInitTracker>
