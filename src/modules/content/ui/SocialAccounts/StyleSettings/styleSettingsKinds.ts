import { DEFAULT_VIDEO_STYLE } from '../../../core/videoStyle/defaultVideoStyle'

/** What differs between the Writing style and Video style settings cards. */
export type StyleSettingsKind = {
  /** Sentence-case name, such as "Writing style". */
  title: string
  /** Lower-case name used in sentences, such as "writing style". */
  noun: string
  operations: { get: string; save: string }
  globalRoute: string
  /** The tracked file in the project that holds its override. */
  projectFile: string
  placeholder: string
  globalDescription: string
  /** The built-in style used when nothing is saved, if the style has one. */
  defaultPrompt?: string
}

export const WRITING_STYLE_KIND: StyleSettingsKind = {
  title: 'Writing style',
  noun: 'writing style',
  operations: { get: 'style.get', save: 'style.save' },
  globalRoute: '#/settings/content-studio/writing-style',
  projectFile: 'content/writing-style.md',
  placeholder:
    'Describe your writing voice, tone, structure, and things to avoid.\n\nExample: Write in plain, direct first-person prose. Lead with what changed and why it matters. Avoid hype, filler, and em-dash overuse.',
  globalDescription:
    'Default voice, tone, and formatting instructions shared across every project.',
}

export const VIDEO_STYLE_KIND: StyleSettingsKind = {
  title: 'Video style',
  noun: 'video style',
  operations: { get: 'videoStyle.get', save: 'videoStyle.save' },
  globalRoute: '#/settings/content-studio/video-style',
  projectFile: 'content/video-style.md',
  placeholder:
    'Describe how post videos look: brand, format and length, structure, footage, pacing, captions, voiceover and music.',
  globalDescription:
    'How the Content Agent makes HyperFrames post videos in every project: look, format, structure, pacing and sound.',
  defaultPrompt: DEFAULT_VIDEO_STYLE,
}
