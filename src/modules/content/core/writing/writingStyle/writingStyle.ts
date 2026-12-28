import {
  readEffectiveStyleForRoot,
  readStyleSetting,
  saveStyleSetting,
  type StyleState,
} from '../../styleSettings/styleSettings'
import type { WritingStore } from '../writingProfiles/writingProfiles'

export type WritingStyleState = StyleState

/**
 * Reads the global writing style prompt, the current project's optional
 * override, and the effective writing style that applies to this project.
 */
export function readWritingStyle(props: { store: WritingStore }): {
  style: WritingStyleState
} {
  return readStyleSetting({ store: props.store, kind: 'writing' })
}

/** Saves either the global writing style or this project's override. */
export function saveWritingStyle(props: {
  store: WritingStore
  scope: 'global' | 'project'
  prompt: string
  override?: boolean
}): { style: WritingStyleState } {
  return saveStyleSetting({ ...props, kind: 'writing' })
}

/**
 * Loads the effective writing style (project override or global default) for a
 * repository root, returning `{ source: 'none', prompt: '' }` when unavailable.
 */
export async function readEffectiveWritingStyleForRoot(props: {
  root: string
}): Promise<WritingStyleState['effective']> {
  return readEffectiveStyleForRoot({ root: props.root, kind: 'writing' })
}
