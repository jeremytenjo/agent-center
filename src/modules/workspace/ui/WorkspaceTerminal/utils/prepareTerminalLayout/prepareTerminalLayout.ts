type Layout = {
  panels?: Record<string, { title?: string; params?: Record<string, unknown> }>
}

export function prepareTerminalLayout(props: { layout: unknown }): { layout: Layout } {
  const layout = structuredClone(props.layout) as Layout
  Object.values(layout.panels ?? {}).forEach((panel) => {
    if (panel.params) {
      delete panel.params.command
      delete panel.params.previewStart
      if (typeof panel.params.defaultTitle === 'string')
        panel.title = panel.params.defaultTitle
    }
  })
  return { layout }
}
