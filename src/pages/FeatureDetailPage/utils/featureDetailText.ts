export const changedSectionDescriptions: Record<string, string> = {
  'Tasks and file scope': 'which files each task may create, modify, or reuse',
  Evaluations: 'what must be tested and what evidence the review must capture',
  Discovery: 'the problem, users, evidence, assumptions, or constraints',
  Requirements: 'what the feature must do',
  'Acceptance criteria': 'the concrete checks that prove the behavior',
  Screens: 'the planned pages and states',
  Rubric: 'the quality bar used during review',
  Decisions: 'the approved implementation choices',
}

export function findingExplanation(finding: { code: string; message: string }): string {
  if (finding.code === 'AC211') {
    return 'This task was implemented against an earlier plan. The implementation is not automatically invalid, but it must be reworked or re-claimed and re-reviewed against the current plan before it can be verified.'
  }
  if (finding.code === 'AC242') {
    return 'This draft still has an unanswered planning question. Answer or remove it before requesting approval.'
  }
  if (finding.code === 'AC226') {
    return 'The plan changed after the last human approval. Review the changed sections and record a new approval.'
  }
  return finding.message
}
