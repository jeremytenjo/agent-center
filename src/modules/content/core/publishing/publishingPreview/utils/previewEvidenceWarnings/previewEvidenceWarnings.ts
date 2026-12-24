import type { ActivityProject } from '../../../../../../../core/activity/projectActivity/projectActivity'
import type { contentEvidence } from '../../../../content/contentEvidence/contentEvidence'
import type { loadContent } from '../../../../content/contentIndex/contentIndex'
import { readContentGeneration } from '../../../../content/generateContentDraft/saveContentGeneration/saveContentGeneration'
import { inspectReleaseAssertions } from '../../../../content/validateGeneratedClaims/validateGeneratedClaims'

type Entry = Awaited<ReturnType<typeof loadContent>>['entry']

/**
 * Flags missing evidence, release or deployment claims, and generated claims
 * that still need review or that the saved text no longer matches.
 */
export function previewEvidenceWarnings(props: {
  project: ActivityProject
  entry: Entry
  text: string[]
  evidence: Awaited<ReturnType<typeof contentEvidence>>['evidence']
  errors: string[]
  warnings: string[]
}) {
  const { entry, text, evidence, errors, warnings } = props
  evidence.unavailable.forEach((item) => {
    const message = `Evidence unavailable (${item.kind}, ${item.reason}).`
    if (item.reason.includes('deleted') || item.reason === 'missing-or-invalidated')
      errors.push(message)
    else warnings.push(message)
  })
  const assertions = inspectReleaseAssertions({
    text: [entry.metadata.title, ...text].join('\n'),
  })
  if (assertions.release)
    warnings.push(
      'The text refers to release or public availability. Confirm it is released before publishing.',
    )
  if (assertions.deployment)
    warnings.push(
      'The text refers to deployment. Confirm it is deployed before publishing.',
    )
  if (evidence.truncated)
    warnings.push(
      'The evidence inspector shows a bounded selection. Review remaining references separately.',
    )
  if (entry.metadata.generation) {
    try {
      const run = readContentGeneration({
        project: props.project,
        id: entry.metadata.generation.id,
      })
      const unresolved = run.draft.validation.claims.filter(
        (item) => item.status !== 'supported',
      )
      if (unresolved.length)
        warnings.push(
          `Generation flagged ${unresolved.length} claims for editorial review. Review their evidence in Content Studio.`,
        )
      if (
        run.draft.body.trimEnd() !== entry.body.trimEnd() ||
        run.draft.title !== entry.metadata.title
      )
        warnings.push(
          'The saved content differs from the generated draft. Review the current text and its claims.',
        )
    } catch {
      warnings.push(
        'The original generation and claim assessment are unavailable in this checkout.',
      )
    }
  }
}
