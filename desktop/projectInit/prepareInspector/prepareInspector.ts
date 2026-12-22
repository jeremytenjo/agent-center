import type { ProjectInitStep } from '../../../src/utils/project/projectInitialization/projectInitialization'
import type { ProjectInit } from '../projectInit'

/**
 * Ask the new project's server to detect its framework and prepare inspect
 * element. It never blocks opening the project: a failure becomes a warning.
 */
export async function prepareInspector(props: { url: string; init: ProjectInit }) {
  props.init.start('framework')
  try {
    const response = await fetch(`${props.url}/api/project/inspector/setup`, {
      method: 'POST',
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) throw new Error(`The project server answered ${response.status}.`)
    const { steps } = (await response.json()) as { steps: ProjectInitStep[] }
    props.init.update(steps)
  } catch (error) {
    props.init.update([
      { id: 'framework', label: 'Detect framework', status: 'skipped' },
      {
        id: 'inspector',
        label: 'Prepare inspect element',
        status: 'warning',
        detail: `Not prepared: ${error instanceof Error ? error.message : String(error)}. It is set up when the preview starts.`,
      },
    ])
  }
}
