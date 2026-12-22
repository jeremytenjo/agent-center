export type FileEditSettings = {
  tabSize: number
  lineWrap: boolean
  rulerColumn: number | null
  autoSave: boolean
  renderWhitespace: boolean
}

const STORAGE_KEY = 'agent-center:file-edit-settings'

const defaults: FileEditSettings = {
  tabSize: 2,
  lineWrap: true,
  rulerColumn: null,
  autoSave: false,
  renderWhitespace: false,
}

export function readFileEditSettings(): FileEditSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Partial<FileEditSettings>
    return {
      tabSize: Math.min(8, Math.max(2, parsed.tabSize ?? defaults.tabSize)),
      lineWrap: parsed.lineWrap ?? defaults.lineWrap,
      rulerColumn:
        parsed.rulerColumn === null
          ? null
          : Math.min(120, Math.max(40, parsed.rulerColumn ?? 80)),
      autoSave: parsed.autoSave ?? defaults.autoSave,
      renderWhitespace: parsed.renderWhitespace ?? defaults.renderWhitespace,
    }
  } catch {
    return defaults
  }
}

export function writeFileEditSettings(
  patch: Partial<FileEditSettings>,
): FileEditSettings {
  const next = { ...readFileEditSettings(), ...patch }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  return next
}
