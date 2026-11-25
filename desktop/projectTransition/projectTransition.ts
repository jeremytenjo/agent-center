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

const settingsIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/></svg>`

const plusIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>`

/**
 * Covers the previous project while the next one boots. The project name, the
 * project logo, and the page title are already known, so the transition mirrors
 * the real project page and only the workspace rows are skeletons.
 */
export function projectTransitionHtml(props: {
  projectName: string
  platform: NodeJS.Platform
  logoDataUrl?: string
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
  .titlebar { height: 32px; display: flex; align-items: center; gap: 8px; padding: 0 8px 0 80px; background: #191919; border-bottom: 1px solid rgb(255 255 255 / 6%); }
  .titlebar-spacer { flex: 1; }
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
  .main { display: flex; min-width: 0; flex: 1; flex-direction: column; }
  .header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; padding: 20px 24px; border-bottom: 1px solid rgb(255 255 255 / 6%); }
  .crumbs { display: flex; align-items: center; gap: 12px; min-width: 0; font-size: 16px; line-height: 1.5; }
  .logo { width: 28px; height: 28px; flex-shrink: 0; object-fit: contain; }
  .logo-placeholder { border-radius: 8px; background: #27272a; animation: pulse 1.4s ease-in-out infinite; }
  .crumb, .crumb-sep { color: #ececec; white-space: nowrap; }
  .crumb-project { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .actions { display: flex; align-items: center; gap: 12px; pointer-events: none; user-select: none; }
  .button { display: inline-flex; height: 32px; align-items: center; gap: 6px; border-radius: 999px; background: #ececec; padding: 0 10px 0 8px; color: #0f0f0f; font-size: 14px; font-weight: 500; line-height: 20px; white-space: nowrap; }
  .button svg, .icon-button svg { width: 16px; height: 16px; flex-shrink: 0; }
  .icon-button { display: inline-flex; width: 32px; height: 32px; align-items: center; justify-content: center; border-radius: 999px; color: #ececec; }
  .bar, .skeleton { background: #242424; border-radius: 6px; animation: pulse 1.4s ease-in-out infinite; }
  @media (max-width: 980px) { .sidebar { width: 300px; flex-basis: 300px; } }
  .bar { height: 12px; }
  main { padding: 40px 24px; width: 100%; }
  h1 { margin: 0; font-size: 30px; font-weight: 500; letter-spacing: -0.02em; }
  .card { margin-top: 28px; overflow: hidden; border: 1px solid #262626; border-radius: 12px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 14px 16px; text-align: left; border-bottom: 1px solid #1f1f1f; }
  th { color: #a1a1aa; font-size: 12px; font-weight: 500; }
  td:last-child, th:last-child { width: 56px; }
  .skeleton { height: 12px; }
  .pill { width: 64px; height: 20px; border-radius: 999px; background: #242424; animation: pulse 1.4s ease-in-out infinite; }
  .empty { width: 100%; height: 12px; background: #242424; border-radius: 6px; animation: pulse 1.4s ease-in-out infinite; }
  @keyframes pulse { 0%, 100% { opacity: .45; } 50% { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .bar, .skeleton, .pill, .empty, .logo-placeholder { animation: none; } }
</style>
</head>
<body aria-busy="true">
  <span role="status" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Loading project…</span>
  ${props.platform === 'darwin' ? '<div class="titlebar" aria-hidden="true"><div class="bar" style="width: 72px"></div><div class="bar" style="width: 8px"></div><div class="bar" style="width: 96px"></div><div class="titlebar-spacer"></div><div class="bar" style="width: 16px"></div></div>' : ''}
  <div class="app">
    <aside class="sidebar" aria-hidden="true">
      <div class="sidebar-header">
        <div class="bar sidebar-title"></div>
        <div class="sidebar-actions"><span class="sidebar-icon"></span><span class="sidebar-icon"></span></div>
      </div>
      <div class="search-skeleton"></div>
      ${Array.from({ length: 3 }, () => '<div class="conversation"><div class="conversation-row"><span class="conversation-dot"></span><div class="skeleton" style="width: 96px"></div></div><div class="skeleton" style="width: 168px"></div><div class="skeleton" style="width: 128px"></div></div>').join('')}
    </aside>
    <div class="main">
      <header class="header">
    <nav class="crumbs" aria-label="Breadcrumb">
      ${
        props.logoDataUrl
          ? `<img class="logo" src="${escapeHtml(props.logoDataUrl)}" alt="" aria-hidden="true">`
          : '<span class="logo logo-placeholder" aria-hidden="true"></span>'
      }
      <span class="crumb">Home</span>
      <span class="crumb-sep" aria-hidden="true">/</span>
      <span class="crumb crumb-project" aria-current="page">${escapeHtml(props.projectName)}</span>
    </nav>
    <div class="actions" aria-hidden="true">
      <span class="button">${plusIcon}New feature</span>
      <span class="icon-button">${settingsIcon}</span>
    </div>
  </header>
  <main>
    <h1>Workspaces</h1>
    <div class="card">
      <table>
        <thead><tr><th>Workspace</th><th>Branch</th><th>Description</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${Array.from({ length: 5 }, () => '<tr><td><div class="skeleton" style="width: 160px"></div></td><td><div class="skeleton" style="width: 208px"></div></td><td><div class="skeleton" style="width: 224px"></div></td><td><div class="pill"></div></td><td><div class="empty"></div></td></tr>').join('')}
        </tbody>
      </table>
    </div>
  </main>
    </div>
  </div>
</body>
</html>`
}
