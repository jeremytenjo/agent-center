/** The fields of a CDP `Accessibility.AXNode` this module reads. */
export type AXNode = {
  nodeId: string
  ignored?: boolean
  role?: { value?: unknown }
  name?: { value?: unknown }
  value?: { value?: unknown }
  properties?: { name: string; value?: { value?: unknown } }[]
  childIds?: string[]
  parentId?: string
  backendDOMNodeId?: number
}

/** Roles that only group other nodes; without a name their children take their place. */
const WRAPPER_ROLES = new Set([
  'generic',
  'none',
  'presentation',
  'GenericContainer',
  'Section',
  'LayoutTable',
  'LayoutTableRow',
  'LayoutTableCell',
  'paragraph',
  'group',
])
const SKIPPED_ROLES = new Set(['InlineTextBox', 'LineBreak', 'ListMarker'])
const VALUE_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton', 'slider'])
const STATE_PROPERTIES = [
  'checked',
  'disabled',
  'expanded',
  'selected',
  'pressed',
  'level',
  'required',
  'focused',
]
const MAX_NAME_LENGTH = 200

function readText(props: { value: unknown }): string {
  if (typeof props.value === 'string') return props.value.replace(/\s+/g, ' ').trim()
  if (typeof props.value === 'number' || typeof props.value === 'boolean')
    return String(props.value)
  return ''
}

function clip(props: { text: string }): string {
  return props.text.length > MAX_NAME_LENGTH
    ? `${props.text.slice(0, MAX_NAME_LENGTH)}…`
    : props.text
}

/** The element reference an agent passes back to act on a node: its backend DOM node id. */
export function formatElementRef(props: { backendNodeId: number }): string {
  return `e${props.backendNodeId}`
}

/** Reads `e123` back into backend DOM node id 123. */
export function parseElementRef(props: { ref: string }): { backendNodeId: number } {
  const match = /^e(\d+)$/.exec(props.ref.trim())
  if (!match)
    throw new Error(`"${props.ref}" is not an element ref. Refs look like e123.`)
  return { backendNodeId: Number(match[1]) }
}

function formatStates(props: { node: AXNode }): string {
  const states: string[] = []
  ;(props.node.properties ?? []).forEach((property) => {
    if (!STATE_PROPERTIES.includes(property.name)) return
    const value = property.value?.value
    if (value === false || value === undefined || value === null || value === 'false')
      return
    if (property.name === 'level') states.push(`[level=${String(value)}]`)
    else if (value === true || value === 'true') states.push(`[${property.name}]`)
    else states.push(`[${property.name}=${String(value)}]`)
  })
  return states.join(' ')
}

/**
 * Turns the flat node list of CDP `Accessibility.getFullAXTree` into an
 * indented outline an agent can read, with a ref on every element it can act
 * on. Wrappers without a name and ignored nodes are flattened away, and text
 * that only repeats its parent's name is left out.
 */
export function buildAccessibilitySnapshot(props: { nodes: AXNode[] }): {
  lines: string[]
} {
  const byId = new Map<string, AXNode>()
  props.nodes.forEach((node) => byId.set(node.nodeId, node))
  const root = props.nodes.find((node) => !node.parentId || !byId.has(node.parentId))
  const lines: string[] = []
  if (!root) return { lines }
  const visited = new Set<string>()

  const visit = (args: { nodeId: string; depth: number; parentName: string }): void => {
    if (visited.has(args.nodeId)) return
    visited.add(args.nodeId)
    const node = byId.get(args.nodeId)
    if (!node) return
    const role = readText({ value: node.role?.value })
    const name = clip({ text: readText({ value: node.name?.value }) })
    const children = node.childIds ?? []
    const descend = (depth: number, parentName: string): void =>
      children.forEach((childId) => visit({ nodeId: childId, depth, parentName }))

    if (SKIPPED_ROLES.has(role)) return
    if (node.ignored || role === 'RootWebArea' || role === 'WebArea') {
      descend(args.depth, args.parentName)
      return
    }
    if (role === 'StaticText') {
      if (name && name !== args.parentName)
        lines.push(`${'  '.repeat(args.depth)}- text: ${JSON.stringify(name)}`)
      return
    }
    if (WRAPPER_ROLES.has(role) && !name) {
      descend(args.depth, args.parentName)
      return
    }
    const value = VALUE_ROLES.has(role)
      ? clip({ text: readText({ value: node.value?.value }) })
      : ''
    const parts = [
      `${'  '.repeat(args.depth)}- ${role || 'node'}`,
      name ? JSON.stringify(name) : '',
      formatStates({ node }),
      node.backendDOMNodeId !== undefined
        ? `[ref=${formatElementRef({ backendNodeId: node.backendDOMNodeId })}]`
        : '',
    ].filter(Boolean)
    lines.push(`${parts.join(' ')}${value ? `: ${JSON.stringify(value)}` : ''}`)
    descend(args.depth + 1, name)
  }

  visit({ nodeId: root.nodeId, depth: 0, parentName: '' })
  return { lines }
}

/** Joins outline lines up to `maxChars`, saying how much was cut and how to find the rest. */
export function limitSnapshot(props: { lines: string[]; maxChars: number }): {
  text: string
  truncated: boolean
} {
  const full = props.lines.join('\n')
  if (full.length <= props.maxChars) return { text: full, truncated: false }
  const cut = full.lastIndexOf('\n', props.maxChars)
  const kept = full.slice(0, cut > 0 ? cut : props.maxChars)
  return {
    text: `${kept}\n[cut: ${full.length - kept.length} more characters. Use browser_find to locate elements further down the page.]`,
    truncated: true,
  }
}

/** Outline lines whose text contains `query` (case-insensitive), with refs, up to `limit`. */
export function findSnapshotLines(props: {
  lines: string[]
  query: string
  limit: number
}): {
  matches: string[]
  total: number
} {
  const needle = props.query.trim().toLowerCase()
  if (!needle) throw new Error('query is required.')
  const all = props.lines.filter((line) => line.toLowerCase().includes(needle))
  return {
    matches: all.slice(0, props.limit).map((line) => line.trim()),
    total: all.length,
  }
}
