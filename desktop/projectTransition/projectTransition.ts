const escapeHtml = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character]!,
  )

const icon = (paths: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`

const icons = {
  plus: icon('<path d="M5 12h14"/><path d="M12 5v14"/>'),
  chevron: icon('<path d="m9 18 6-6-6-6"/>'),
  ellipsis: icon(
    '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  ),
  globe: icon(
    '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  ),
  terminal: icon('<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>'),
  folder: icon(
    '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  ),
  code: icon('<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>'),
  scripts: icon(
    '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  ),
  settings: icon(
    '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
  ),
}

/** The workspace panels, in the order the project page shows them. */
const panelTabs: { label: string; icon: string }[] = [
  { label: 'Browser', icon: icons.globe },
  { label: 'Terminal', icon: icons.terminal },
  { label: 'Files', icon: icons.folder },
  { label: 'Source Code', icon: icons.code },
  { label: 'NPM Scripts', icon: icons.scripts },
  { label: 'Project Settings', icon: icons.settings },
]

/**
 * Covers the previous project while the next one boots. The project home is
 * the main workspace, so the transition mirrors it: the title bar, the agents
 * sidebar, and the workspace panel tabs are known; the browser content is a
 * skeleton until the project's own page loads.
 */
export function projectTransitionHtml(props: {
  projectName: string
  platform: NodeJS.Platform
}): string {
  return `<!doctype html>
<html lang="en" style="height:100%">
<head>
<meta charset="utf-8">
<meta name="color-scheme" content="dark">
<title>Loading project</title>
<style>
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body { margin: 0; display: flex; flex-direction: column; background: #0f0f0f; color: #ececec; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  svg { width: 14px; height: 14px; flex-shrink: 0; }
  .titlebar { height: 32px; display: flex; align-items: center; gap: 8px; padding: 0 8px 0 80px; background: #191919; border-bottom: 1px solid rgb(255 255 255 / 6%); font-size: 13px; color: #a1a1aa; white-space: nowrap; }
  .titlebar .crumbs { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .titlebar .crumbs svg { width: 12px; height: 12px; }
  .titlebar .current { color: #ececec; overflow: hidden; text-overflow: ellipsis; }
  .titlebar-actions { display: flex; align-items: center; gap: 12px; margin-left: auto; }
  .titlebar-action { display: inline-flex; align-items: center; gap: 4px; }
  .app { display: flex; flex: 1; min-height: 0; }
  .sidebar { display: flex; width: 384px; flex: 0 0 384px; flex-direction: column; gap: 12px; min-height: 0; padding: 16px; border-right: 1px solid rgb(255 255 255 / 6%); overflow: hidden; }
  .sidebar-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px 4px 0; }
  .sidebar-title { width: 58px; height: 20px; }
  .sidebar-actions { display: flex; align-items: center; gap: 8px; }
  .sidebar-icon { width: 28px; height: 28px; border-radius: 999px; background: #242424; animation: pulse 1.4s ease-in-out infinite; }
  .search-skeleton { height: 32px; border-radius: 8px; background: #242424; animation: pulse 1.4s ease-in-out infinite; }
  .conversation { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid #1f1f1f; border-radius: 12px; }
  .conversation-row { display: flex; align-items: center; gap: 8px; min-height: 14px; }
  .conversation-dot { width: 6px; height: 6px; flex-shrink: 0; border-radius: 999px; background: #3f3f46; }
  .workspace { display: flex; min-width: 0; flex: 1; flex-direction: column; }
  .panel-tabs { display: flex; height: 36px; flex-shrink: 0; align-items: stretch; background: #1a1a1a; overflow: hidden; }
  .panel-tab { display: inline-flex; align-items: center; gap: 8px; padding: 0 14px; color: #8b8b93; font-size: 13px; white-space: nowrap; }
  .panel-tab.active { background: #0f0f0f; color: #ececec; }
  .page-tabs { display: flex; height: 36px; flex-shrink: 0; align-items: center; gap: 8px; padding: 0 8px; border-bottom: 1px solid #1f1f1f; }
  .page-tab { width: 120px; height: 24px; border-radius: 6px; }
  .address { display: flex; height: 40px; flex-shrink: 0; align-items: center; gap: 12px; padding: 0 12px; border-bottom: 1px solid #1f1f1f; }
  .address .dot { width: 16px; height: 16px; border-radius: 4px; }
  .address .url { flex: 1; height: 26px; border-radius: 8px; }
  .page { display: flex; flex: 1; min-height: 0; flex-direction: column; align-items: center; gap: 16px; padding: 96px 24px; }
  .bar, .skeleton, .page-tab, .address .dot, .address .url { background: #242424; border-radius: 6px; animation: pulse 1.4s ease-in-out infinite; }
  .bar { height: 12px; }
  .skeleton { height: 12px; }
  @media (max-width: 980px) { .sidebar { width: 300px; flex-basis: 300px; } }
  @keyframes pulse { 0%, 100% { opacity: .45; } 50% { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .bar, .skeleton, .page-tab, .address .dot, .address .url, .sidebar-icon, .search-skeleton { animation: none; } }
</style>
</head>
<body aria-busy="true">
  <span role="status" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Loading project…</span>
  ${
    props.platform === 'darwin'
      ? `<div class="titlebar" aria-hidden="true">
    <div class="crumbs">
      <span>Agent Center</span>${icons.chevron}<span class="current">${escapeHtml(props.projectName)}</span>${icons.chevron}<span class="current">Main</span>
    </div>
    <div class="titlebar-actions">
      <span class="titlebar-action">${icons.plus}New feature</span>
      <div class="bar" style="width: 112px"></div>
      ${icons.ellipsis}
    </div>
  </div>`
      : ''
  }
  <div class="app">
    <aside class="sidebar" aria-hidden="true">
      <div class="sidebar-header">
        <div class="bar sidebar-title"></div>
        <div class="sidebar-actions"><span class="sidebar-icon"></span><span class="sidebar-icon"></span></div>
      </div>
      <div class="search-skeleton"></div>
      ${Array.from({ length: 3 }, () => '<div class="conversation"><div class="conversation-row"><span class="conversation-dot"></span><div class="skeleton" style="width: 96px"></div></div><div class="skeleton" style="width: 168px"></div><div class="skeleton" style="width: 128px"></div></div>').join('')}
    </aside>
    <div class="workspace" aria-hidden="true">
      <div class="panel-tabs">
        ${panelTabs.map((tab, index) => `<span class="panel-tab${index === 0 ? ' active' : ''}">${tab.icon}${tab.label}</span>`).join('')}
      </div>
      <div class="page-tabs"><span class="page-tab"></span></div>
      <div class="address"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="url"></span></div>
      <div class="page">
        <div class="skeleton" style="width: 120px"></div>
        <div class="skeleton" style="width: 280px; height: 40px; border-radius: 10px"></div>
        <div class="skeleton" style="width: 420px; max-width: 80%"></div>
        <div class="skeleton" style="width: 360px; max-width: 70%"></div>
      </div>
    </div>
  </div>
</body>
</html>`
}
