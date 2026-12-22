/**
 * Progress for adding or creating a project. The desktop main process runs the
 * steps and sends the list to the Projects page; the project server reports
 * its own steps (inspect element) in the same shape.
 */
export type ProjectInitStepStatus =
  | 'pending'
  | 'running'
  | 'done'
  | 'waiting'
  | 'skipped'
  | 'warning'
  | 'failed'

export type ProjectInitStep = {
  id: string
  label: string
  status: ProjectInitStepStatus
  detail?: string
}

export type ProjectInitProgress = {
  flow: 'add' | 'create'
  projectName: string
  steps: ProjectInitStep[]
  finished: boolean
  error?: string
}

/** Replace steps by id, keeping order; unknown ids are appended. */
export function updateInitSteps(props: {
  steps: ProjectInitStep[]
  updates: ProjectInitStep[]
}): { steps: ProjectInitStep[] } {
  const steps = props.steps.map(
    (step) => props.updates.find((update) => update.id === step.id) ?? step,
  )
  for (const update of props.updates)
    if (!steps.some((step) => step.id === update.id)) steps.push(update)
  return { steps }
}

/** Mark the running step failed, so an error shows where it happened. */
export function failRunningStep(props: { steps: ProjectInitStep[]; error: string }): {
  steps: ProjectInitStep[]
} {
  let marked = false
  const steps = props.steps.map((step) => {
    if (marked || step.status !== 'running') return step
    marked = true
    return { ...step, status: 'failed' as const, detail: props.error }
  })
  return { steps }
}

export const FRAMEWORK_LABELS = {
  expo: 'Expo',
  next: 'Next.js',
  vite: 'Vite',
  webpack: 'Webpack',
} as const

/** The inspect element steps for a project that has no supported framework yet. */
export function waitingInspectorSteps(): { steps: ProjectInitStep[] } {
  return {
    steps: [
      {
        id: 'framework',
        label: 'Detect framework',
        status: 'waiting',
        detail: 'No Vite, Next.js, or Expo yet',
      },
      {
        id: 'inspector',
        label: 'Prepare inspect element',
        status: 'waiting',
        detail: 'Sets up when the project adds Vite, Next.js, or Expo',
      },
    ],
  }
}
