import type { FeatureTab } from '../../../../../app/routing/useHashRoute/useHashRoute'

/** Each tab's footer: the section it approves, its prompt, and its neighbours. */
export function tabFooters(props: {
  rubricComplete: boolean
  decisionComplete: boolean
  isDraft: boolean
  tabStatus: Record<FeatureTab, { detail: string; complete: boolean }>
}) {
  const { rubricComplete, decisionComplete, isDraft, tabStatus } = props
  const footer: Record<
    FeatureTab,
    {
      section?: 'summary' | 'flow' | 'architecture' | 'tasks' | 'evals'
      label?: string
      prompt: string
      status?: string
      previous?: FeatureTab
      next?: FeatureTab
    }
  > = {
    summary: {
      section: 'summary',
      label: 'Summary',
      prompt: 'Confirm the summary is correct for this plan.',
      next: 'flow',
    },
    flow: {
      section: 'flow',
      label: 'Flow',
      prompt: 'Confirm the flow is correct for this plan.',
      previous: 'summary',
      next: 'architecture',
    },
    architecture: {
      section: 'architecture',
      label: 'Architecture',
      prompt: 'Confirm the planned architecture is correct for this plan.',
      previous: 'flow',
      next: 'tasks',
    },
    tasks: {
      section: 'tasks',
      label: 'Tasks',
      prompt: 'Confirm the task plan is correct for this plan.',
      previous: 'architecture',
      next: 'rubrics',
    },
    rubrics: {
      prompt: rubricComplete ? '' : 'Review each rubric and record its human approval.',
      status: tabStatus.rubrics.detail,
      previous: 'tasks',
      next: 'evals',
    },
    evals: {
      section: 'evals',
      label: 'Evals',
      prompt: 'Approve the evaluation definitions for this plan.',
      previous: 'rubrics',
      next: 'decisions',
    },
    decisions: {
      prompt: decisionComplete
        ? ''
        : 'Approve each proposed decision before implementation.',
      status: tabStatus.decisions.detail,
      previous: 'evals',
      ...(isDraft ? {} : { next: 'implement' as const }),
    },
    implement: {
      prompt: 'Verify each task to complete the feature.',
      status: tabStatus.implement.detail,
      previous: 'decisions',
    },
  }
  return { footer }
}
