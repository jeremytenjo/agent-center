import { registerCustomTheme, resolveTheme, type DiffsTheme } from '@pierre/diffs'

const STRING_SCOPE = /\b(?:string|regexp)\b/
const themes = [
  { name: 'agent-center-dark', base: 'pierre-dark', color: '#bde18a' },
  { name: 'agent-center-light', base: 'pierre-light', color: '#4d7c0f' },
] as const

function withStringColor(theme: DiffsTheme, color: string): DiffsTheme {
  const settings = theme.textmate?.settings ?? []
  return {
    ...theme,
    textmate: theme.textmate
      ? {
          ...theme.textmate,
          settings: [
            ...settings.map((rule) => {
              const scopes = Array.isArray(rule.scope) ? rule.scope : [rule.scope ?? '']
              return scopes.some((scope) => STRING_SCOPE.test(scope))
                ? {
                    ...rule,
                    settings: { ...rule.settings, foreground: color },
                  }
                : rule
            }),
            {
              // Regex flags are tokenized as keyword.other inside string.regexp.
              scope: 'string.regexp keyword',
              settings: { foreground: color },
            },
          ],
        }
      : undefined,
  }
}

let registered = false

/** Register diff themes whose strings match the CodeMirror editor's strings. */
export function registerAgentCenterDiffThemes(): void {
  if (registered) return
  registered = true
  for (const theme of themes) {
    registerCustomTheme(
      theme.name,
      async () => {
        const base = await resolveTheme(theme.base)
        const customized = withStringColor(base, theme.color)
        return {
          ...customized,
          name: theme.name,
          textmate: customized.textmate
            ? {
                ...customized.textmate,
                name: theme.name,
                displayName: theme.name,
              }
            : undefined,
        }
      },
      'diffs',
    )
  }
}
