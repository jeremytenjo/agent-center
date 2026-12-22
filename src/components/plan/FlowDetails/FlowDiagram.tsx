import { useEffect, useMemo, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'

import type { FeatureDefinition } from '@agent-center/schemas/feature.schema'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@agent-center/components/ui/select'

type ScreenNodeData = {
  screenId: string
  title: string
  route?: string
  states: string[]
  selfTransitions: string[]
  isStart: boolean
} & Record<string, unknown>

type ScreenNode = Node<ScreenNodeData, 'screen'>

const FLOW_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
]

function edgeLabel(label: string | undefined): string {
  if (!label) return 'transition'
  return label.replace(/\s+selected$/i, '')
}

function ScreenFlowNode({ data }: NodeProps<ScreenNode>) {
  return (
    <div className='w-[236px] border border-border bg-card px-3 py-2.5 text-card-foreground shadow-lg'>
      <Handle
        id='flow-target'
        type='target'
        position={Position.Top}
        className='!size-2 !border-border !bg-primary'
      />
      <div className='flex items-center justify-between gap-2'>
        <span className='font-mono text-[10px] text-muted-foreground'>
          {data.screenId}
        </span>
        {data.isStart ? (
          <span className='border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary'>
            Start
          </span>
        ) : null}
      </div>
      <div className='mt-1 text-sm font-medium leading-snug'>{data.title}</div>
      {data.route ? (
        <div className='mt-0.5 truncate font-mono text-[10px] text-muted-foreground'>
          {data.route}
        </div>
      ) : null}
      {data.states.length > 0 ? (
        <div className='mt-2 text-[10px] text-muted-foreground'>
          {data.states.length} state(s)
        </div>
      ) : null}
      {data.selfTransitions.length > 0 ? (
        <div className='mt-2 border-t border-border pt-1 text-[10px] text-muted-foreground'>
          ↻ {data.selfTransitions.join(' · ')}
        </div>
      ) : null}
      <Handle
        id='flow-source'
        type='source'
        position={Position.Bottom}
        className='!size-2 !border-border !bg-primary'
      />
    </div>
  )
}

const nodeTypes = { screen: ScreenFlowNode } satisfies NodeTypes

function buildGraph(props: {
  feature: FeatureDefinition
  flow: FeatureDefinition['flows'][number]
  color: string
}): { nodes: ScreenNode[]; edges: Edge[] } {
  const screenById = new Map(props.feature.screens.map((screen) => [screen.id, screen]))
  const screenIds = new Set<string>(props.flow.screenIds)
  for (const step of props.flow.steps) {
    screenIds.add(step.from)
    screenIds.add(step.to)
  }

  const ids = [...screenIds]
  const inbound = new Map(ids.map((id) => [id, 0]))
  for (const step of props.flow.steps) {
    if (step.from !== step.to) inbound.set(step.to, (inbound.get(step.to) ?? 0) + 1)
  }

  const roots = ids.filter((id) => (inbound.get(id) ?? 0) === 0)
  const startIds = roots.length > 0 ? roots : ids.slice(0, 1)
  const layerById = new Map<string, number>(startIds.map((id) => [id, 0]))
  const queue = [...startIds]

  while (queue.length > 0) {
    const current = queue.shift()
    if (!current) break
    const nextLayer = (layerById.get(current) ?? 0) + 1
    for (const step of props.flow.steps) {
      if (step.from !== current || step.to === current || layerById.has(step.to)) continue
      layerById.set(step.to, nextLayer)
      queue.push(step.to)
    }
  }
  for (const id of ids) if (!layerById.has(id)) layerById.set(id, 0)

  const layers = new Map<number, string[]>()
  for (const id of ids) {
    const layer = layerById.get(id) ?? 0
    layers.set(layer, [...(layers.get(layer) ?? []), id])
  }

  const nodes: ScreenNode[] = ids.map((id) => {
    const screen = screenById.get(id)
    const layer = layerById.get(id) ?? 0
    const peers = layers.get(layer) ?? [id]
    const index = peers.indexOf(id)
    const columns = Math.min(peers.length, 3)
    const row = Math.floor(index / columns)
    const column = index % columns
    return {
      id,
      type: 'screen',
      position: {
        x: (column - (columns - 1) / 2) * 280,
        y: layer * 180 + row * 145,
      },
      data: {
        screenId: id,
        title: screen?.title ?? id,
        ...(screen?.route ? { route: screen.route } : {}),
        states: screen?.states ?? [],
        selfTransitions: props.flow.steps
          .filter((step) => step.from === id && step.to === id)
          .map((step) => step.label ?? step.condition ?? 'self transition'),
        isStart: startIds.includes(id),
      },
    }
  })

  const edges: Edge[] = props.flow.steps
    .filter((step) => step.from !== step.to)
    .map((step, index) => {
      return {
        id: `${props.flow.id}-${index}`,
        source: step.from,
        target: step.to,
        sourceHandle: 'flow-source',
        targetHandle: 'flow-target',
        type: 'default',
        label: edgeLabel(step.label),
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 16,
          height: 16,
          color: props.color,
        },
        style: { stroke: props.color, strokeWidth: 1.5 },
        labelStyle: { fill: 'var(--foreground)', fontSize: 10 },
        labelBgStyle: { fill: 'var(--card)', fillOpacity: 0.95 },
        labelBgPadding: [3, 1],
        labelBgBorderRadius: 0,
      }
    })

  return { nodes, edges }
}

export function FlowDiagram(props: { feature: FeatureDefinition }) {
  const { feature } = props
  const [activeFlowId, setActiveFlowId] = useState(feature.flows[0]?.id ?? '')
  const activeFlow =
    feature.flows.find((flow) => flow.id === activeFlowId) ?? feature.flows[0]

  const graph = useMemo(
    () =>
      activeFlow
        ? buildGraph({
            feature,
            flow: activeFlow,
            color:
              FLOW_COLORS[feature.flows.indexOf(activeFlow) % FLOW_COLORS.length] ??
              FLOW_COLORS[0]!,
          })
        : { nodes: [], edges: [] },
    [activeFlow, feature],
  )
  const [nodes, setNodes, onNodesChange] = useNodesState<ScreenNode>(graph.nodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(graph.edges)

  useEffect(() => {
    setNodes(graph.nodes)
    setEdges(graph.edges)
  }, [graph, setEdges, setNodes])

  if (!activeFlow) return null

  return (
    <div className='flex flex-col gap-3'>
      <div className='flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between'>
        <div>
          <p className='text-sm font-medium'>{activeFlow.title}</p>
          {activeFlow.description ? (
            <p className='text-xs text-muted-foreground'>{activeFlow.description}</p>
          ) : null}
        </div>
        <Select value={activeFlow.id} onValueChange={setActiveFlowId}>
          <SelectTrigger className='w-full sm:w-[260px]' aria-label='Select flow'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {feature.flows.map((flow) => (
                <SelectItem key={flow.id} value={flow.id}>
                  {flow.id} · {flow.title}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>

      <div className='h-[600px] w-full border border-border bg-card/40'>
        <ReactFlow
          key={activeFlow.id}
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          nodeTypes={nodeTypes}
          colorMode='dark'
          fitView
          fitViewOptions={{ padding: 0.15 }}
          minZoom={0.4}
          maxZoom={1.4}
          nodesConnectable={false}
          proOptions={{ hideAttribution: true }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={20}
            size={1}
            color='var(--border)'
          />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </div>
  )
}
