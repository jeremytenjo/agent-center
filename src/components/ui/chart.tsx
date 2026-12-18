import * as React from 'react'
import * as RechartsPrimitive from 'recharts'

import { cn } from 'cn'

/** shadcn/ui Chart: Recharts with theme colors from a config. */
export type ChartConfig = Record<string, { label?: React.ReactNode; color?: string }>

type ChartContextProps = { config: ChartConfig }

const ChartContext = React.createContext<ChartContextProps | null>(null)

function useChart() {
  const context = React.useContext(ChartContext)
  if (!context) throw new Error('useChart must be used within a <ChartContainer />')
  return context
}

function ChartContainer({
  id,
  className,
  children,
  config,
  ...props
}: React.ComponentProps<'div'> & {
  config: ChartConfig
  children: React.ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>['children']
}) {
  const uniqueId = React.useId()
  const chartId = `chart-${id || uniqueId.replace(/:/g, '')}`
  const style = Object.fromEntries(
    Object.entries(config)
      .filter(([, item]) => item.color)
      .map(([key, item]) => [`--color-${key}`, item.color]),
  ) as React.CSSProperties

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-slot='chart'
        data-chart={chartId}
        style={style}
        className={cn(
          "flex aspect-video justify-center text-xs [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/50 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-layer]:outline-hidden [&_.recharts-polar-grid_[stroke='#ccc']]:stroke-border [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted [&_.recharts-sector]:outline-hidden [&_.recharts-sector[stroke='#fff']]:stroke-transparent [&_.recharts-surface]:outline-hidden",
          className,
        )}
        {...props}
      >
        <RechartsPrimitive.ResponsiveContainer>
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  )
}

const ChartTooltip = RechartsPrimitive.Tooltip

type TooltipItem = {
  name?: string | number
  value?: unknown
  dataKey?: string | number
  color?: string
  payload?: { fill?: string }
}

function ChartTooltipContent(props: {
  active?: boolean
  payload?: TooltipItem[]
  label?: React.ReactNode
  className?: string
  hideLabel?: boolean
}) {
  const { config } = useChart()
  if (!props.active || !props.payload?.length) return null
  return (
    <div
      className={cn(
        'grid min-w-32 items-start gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl',
        props.className,
      )}
    >
      {!props.hideLabel && props.label !== undefined && (
        <div className='font-medium'>{props.label}</div>
      )}
      <div className='grid gap-1.5'>
        {props.payload.map((item, index) => {
          const key = String(item.dataKey ?? item.name ?? index)
          const color = item.payload?.fill ?? item.color
          return (
            <div key={key} className='flex w-full items-center gap-2'>
              <div
                className='size-2.5 shrink-0 rounded-[2px]'
                style={{ backgroundColor: color }}
              />
              <span className='text-muted-foreground'>
                {config[key]?.label ?? item.name ?? key}
              </span>
              <span className='ml-auto font-mono font-medium tabular-nums'>
                {typeof item.value === 'number'
                  ? item.value.toLocaleString()
                  : String(item.value ?? '')}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const ChartLegend = RechartsPrimitive.Legend

export { ChartContainer, ChartLegend, ChartTooltip, ChartTooltipContent }
