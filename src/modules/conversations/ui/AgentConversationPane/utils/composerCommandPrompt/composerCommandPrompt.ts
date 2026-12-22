import type { ComposerCommand } from '../../../ComposerInput/ComposerInput'

const prompts: Partial<Record<ComposerCommand, string>> = {
  review:
    'Review the current changes. Report correctness issues, risks, missing tests, and concrete fixes.',
  plan: 'Break this work into a step-by-step implementation plan with file-level changes, risks, and verification steps.',
  summarize:
    'Summarize the current state: what is done, open decisions, blockers, and the next actions.',
}

/** The draft a prompt command puts in the composer, or an empty string for other commands. */
export function composerCommandPrompt(props: { command: ComposerCommand }): {
  prompt: string
} {
  return { prompt: prompts[props.command] ?? '' }
}
