/** Project context read by the composer independently of conversation data. */
export function conversationBackground(path: string) {
  if (path === '/api/project/workspaces') return Response.json({ workspaces: [] })
  if (path === '/api/source-control/status')
    return Response.json({ isRepo: false, files: [], commits: [], changedFiles: 0 })
  if (path === '/api/provider-source')
    return Response.json({
      scope: 'global',
      source: { type: 'global' },
      providerRoot: '/global',
      overriddenDefaults: [],
    })
}
