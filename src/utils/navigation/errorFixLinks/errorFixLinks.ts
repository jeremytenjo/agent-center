/** A page in the app where the person can fix what an error describes. */
export type ErrorFixLink = { label: string; href: string }

/**
 * Error copy names the place to fix a problem ("Open General settings, …").
 * Each rule turns such a phrase into a link to that page. Phrases are matched
 * case-sensitively, as the app's copy writes them, so "under AI providers"
 * (a section of General settings) does not also link the global page.
 */
const rules: { pattern: RegExp; link: ErrorFixLink }[] = [
  {
    pattern: /\bGeneral settings\b|\b[Pp]roject settings\b/,
    link: { label: 'Open General settings', href: '#/agent-center/settings/general' },
  },
  {
    pattern: /\bagent-center\.config\.ts\b/,
    link: {
      label: 'Open Project Configuration',
      href: '#/agent-center/settings/config',
    },
  },
  {
    pattern: /\bAI Providers\b|\bAgent Center settings\b/,
    link: { label: 'Open AI Providers', href: '#/settings/ai-providers' },
  },
  {
    pattern: /\bSettings(?:,| →) Email\b|\bconnect Gmail\b/,
    link: { label: 'Open Email settings', href: '#/settings/email' },
  },
  {
    pattern: /\bSettings → Phone Access\b|\bPhone Access settings\b/,
    link: { label: 'Open Phone Access', href: '#/settings/phone-access' },
  },
]

/** The pages an error message points the person to, in the order of the rules. */
export function errorFixLinks(props: { message: string | null | undefined }): {
  links: ErrorFixLink[]
} {
  const message = props.message ?? ''
  if (!message) return { links: [] }
  const links = rules
    .filter((rule) => rule.pattern.test(message))
    .map((rule) => rule.link)
    .filter((link, index, all) => all.findIndex((l) => l.href === link.href) === index)
  return { links }
}
