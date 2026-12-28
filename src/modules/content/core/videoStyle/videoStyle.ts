import {
  readEffectiveStyleForRoot,
  readStyleSetting,
  saveStyleSetting,
  type StyleState,
} from '../styleSettings/styleSettings'
import type { WritingStore } from '../writing/writingProfiles/writingProfiles'
import { DEFAULT_VIDEO_STYLE } from './defaultVideoStyle'

export type VideoStyleState = StyleState

/**
 * Reads the global video style, the current project's optional override, and
 * the effective style the Content Agent's HyperFrames videos follow. Without a
 * saved style, the built-in default applies.
 */
export function readVideoStyle(props: { store: WritingStore }): {
  style: VideoStyleState
} {
  return readStyleSetting({
    store: props.store,
    kind: 'video',
    fallback: DEFAULT_VIDEO_STYLE,
  })
}

/** Saves either the global video style or this project's override. */
export function saveVideoStyle(props: {
  store: WritingStore
  scope: 'global' | 'project'
  prompt: string
  override?: boolean
}): { style: VideoStyleState } {
  return saveStyleSetting({ ...props, kind: 'video', fallback: DEFAULT_VIDEO_STYLE })
}

/** Loads the effective video style for a repository root; the default when unavailable. */
export async function readEffectiveVideoStyleForRoot(props: {
  root: string
}): Promise<VideoStyleState['effective']> {
  return readEffectiveStyleForRoot({
    root: props.root,
    kind: 'video',
    fallback: DEFAULT_VIDEO_STYLE,
  })
}
