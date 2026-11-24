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

/**
 * Covers the previous project while the next one boots. The project name and
 * page title are already known, so only the workspace rows are skeletons.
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
  body { margin: 0; background: #0f0f0f; color: #f4f4f5; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  .titlebar { height: 32px; display: flex; align-items: center; gap: 8px; padding: 0 8px 0 80px; background: #191919; border-bottom: 1px solid #262626; }
  .titlebar-spacer { flex: 1; }
  .header { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 20px 24px; border-bottom: 1px solid #262626; }
  .crumbs { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .logo { width: 28px; height: 28px; border-radius: 8px; background: #27272a; }
  .crumb { font-size: 13px; color: #a1a1aa; white-space: nowrap; }
  .crumb.project { color: #f4f4f5; font-weight: 500; overflow: hidden; text-overflow: ellipsis; }
  .crumb-sep { color: #52525b; font-size: 13px; }
  .bar, .skeleton { background: #242424; border-radius: 6px; animation: pulse 1.4s ease-in-out infinite; }
  .bar { height: 12px; }
  .actions { display: flex; gap: 12px; }
  .action { width: 120px; height: 32px; border-radius: 999px; background: #242424; animation: pulse 1.4s ease-in-out infinite; }
  .icon { width: 32px; height: 32px; border-radius: 10px; background: #242424; animation: pulse 1.4s ease-in-out infinite; }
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
  @media (prefers-reduced-motion: reduce) { .bar, .skeleton, .action, .icon, .pill, .empty { animation: none; } }
</style>
</head>
<body aria-busy="true">
  <span role="status" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Loading project…</span>
  ${props.platform === 'darwin' ? '<div class="titlebar" aria-hidden="true"><div class="bar" style="width: 72px"></div><div class="bar" style="width: 8px"></div><div class="bar" style="width: 96px"></div><div class="titlebar-spacer"></div><div class="bar" style="width: 16px"></div></div>' : ''}
  <div class="header">
    <div class="crumbs">
      <div class="logo"></div>
      <span class="crumb">Agent Center</span>
      <span class="crumb-sep" aria-hidden="true">/</span>
      <span class="crumb project">${escapeHtml(props.projectName)}</span>
    </div>
    <div class="actions">
      <div class="action"></div>
      <div class="icon"></div>
    </div>
  </div>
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
</body>
</html>`
}
