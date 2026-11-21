export function detectCycles(props: {
  nodes: string[]
  edges: { from: string; to: string }[]
}): {
  cycles: string[][]
} {
  const adjacency = new Map<string, string[]>()
  for (const node of props.nodes) adjacency.set(node, [])
  for (const edge of props.edges) {
    if (!adjacency.has(edge.from)) adjacency.set(edge.from, [])
    adjacency.get(edge.from)?.push(edge.to)
  }

  const state = new Map<string, 'unvisited' | 'visiting' | 'visited'>()
  const stack: string[] = []
  const cycles: string[][] = []
  const seenCycles = new Set<string>()

  const visit = (node: string): void => {
    state.set(node, 'visiting')
    stack.push(node)
    for (const next of adjacency.get(node) ?? []) {
      const nextState = state.get(next) ?? 'unvisited'
      if (nextState === 'visiting') {
        const start = stack.indexOf(next)
        if (start >= 0) {
          const cycle = stack.slice(start)
          const key = [...cycle].sort().join('->')
          if (!seenCycles.has(key)) {
            seenCycles.add(key)
            cycles.push(cycle)
          }
        }
        continue
      }
      if (nextState === 'unvisited') visit(next)
    }
    stack.pop()
    state.set(node, 'visited')
  }

  for (const node of props.nodes) {
    if ((state.get(node) ?? 'unvisited') === 'unvisited') visit(node)
  }
  return { cycles }
}
