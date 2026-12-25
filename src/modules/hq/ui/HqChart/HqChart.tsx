import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from 'recharts'

import { useApiResource } from '../../../../utils/api/useApiResource/useApiResource'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '../../../../components/ui/chart'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Skeleton } from '../../../../components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../components/ui/table'
import type { HqChartSpec, HqQueryResult } from '../../../../schemas/hq.schema'
import { HQ_EVENTS, type HqChartDataResponse } from '../utils/hqApi/hqApi'

const COLORS = [1, 2, 3, 4, 5].map((index) => `var(--chart-${index})`)

const cellText = (value: unknown): string =>
  value === null || value === undefined
    ? ''
    : typeof value === 'number'
      ? value.toLocaleString()
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value)

/** Draws a query result the way its chart spec says. */
export function HqChartBody(props: { chart: HqChartSpec; result: HqQueryResult }) {
  const { columns, rows } = props.result
  const spec = props.chart.chart
  if (!rows.length)
    return <p className='py-6 text-center text-sm text-muted-foreground'>No data yet</p>

  const indexOf = (name: string | undefined, fallback: number): number => {
    const index = name ? columns.indexOf(name) : -1
    return index === -1 ? fallback : index
  }
  const xIndex = indexOf(spec.x, 0)
  const yIndexes = (spec.y?.length ? spec.y : columns.filter((_, i) => i !== xIndex))
    .map((name) => columns.indexOf(name))
    .filter((index) => index !== -1)
    .slice(0, 8)

  if (spec.type === 'number') {
    const value = rows[0]?.[yIndexes[0] ?? 0]
    return <p className='py-2 text-3xl font-semibold tabular-nums'>{cellText(value)}</p>
  }

  if (spec.type === 'table')
    return (
      <div className='max-h-80 overflow-auto'>
        <Table>
          <TableHeader>
            <TableRow>
              {columns.map((column) => (
                <TableHead key={column}>{column}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, rowIndex) => (
              <TableRow key={rowIndex}>
                {row.map((value, cellIndex) => (
                  <TableCell key={cellIndex} className='max-w-80 truncate'>
                    {cellText(value)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    )

  const keys = yIndexes.map((_, index) => `s${index}`)
  const config: ChartConfig = Object.fromEntries(
    yIndexes.map((columnIndex, index) => [
      `s${index}`,
      { label: columns[columnIndex], color: COLORS[index % COLORS.length] },
    ]),
  )
  const data = rows.map((row) => ({
    x: cellText(row[xIndex]),
    ...Object.fromEntries(
      yIndexes.map((columnIndex, index) => [`s${index}`, Number(row[columnIndex]) || 0]),
    ),
  }))

  if (spec.type === 'pie')
    return (
      <ChartContainer config={config} className='aspect-auto h-64 w-full'>
        <PieChart>
          <ChartTooltip content={<ChartTooltipContent hideLabel />} />
          <Pie data={data} dataKey='s0' nameKey='x' innerRadius='45%'>
            {data.map((item, index) => (
              <Cell key={item.x + index} fill={COLORS[index % COLORS.length]} />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
    )

  const axes = [
    <CartesianGrid key='grid' vertical={false} />,
    <XAxis key='x' dataKey='x' tickLine={false} axisLine={false} minTickGap={24} />,
    <YAxis key='y' tickLine={false} axisLine={false} width={44} />,
    <ChartTooltip key='tooltip' content={<ChartTooltipContent />} />,
  ]
  return (
    <ChartContainer config={config} className='aspect-auto h-64 w-full'>
      {spec.type === 'bar' ? (
        <BarChart data={data}>
          {axes}
          {keys.map((key) => (
            <Bar key={key} dataKey={key} fill={`var(--color-${key})`} radius={4} />
          ))}
        </BarChart>
      ) : spec.type === 'area' ? (
        <AreaChart data={data}>
          {axes}
          {keys.map((key) => (
            <Area
              key={key}
              dataKey={key}
              type='monotone'
              stroke={`var(--color-${key})`}
              fill={`var(--color-${key})`}
              fillOpacity={0.2}
            />
          ))}
        </AreaChart>
      ) : (
        <LineChart data={data}>
          {axes}
          {keys.map((key) => (
            <Line
              key={key}
              dataKey={key}
              type='monotone'
              stroke={`var(--color-${key})`}
              strokeWidth={2}
              dot={false}
            />
          ))}
        </LineChart>
      )}
    </ChartContainer>
  )
}

/** A saved chart with live data. Without `chart`, the spec is loaded by id. */
export function HqChart(props: { chartId: string; chart?: HqChartSpec }) {
  const spec = useApiResource<{ chart: HqChartSpec }>({
    path: props.chart ? null : `/api/hq/charts/${props.chartId}`,
    events: HQ_EVENTS,
  })
  const chart = props.chart ?? spec.data?.chart
  const data = useApiResource<HqChartDataResponse>({
    path: chart ? `/api/hq/charts/${props.chartId}/data` : null,
    events: HQ_EVENTS,
    pollMs: 5 * 60_000,
  })
  const error = spec.error ?? data.error
  if (error) return <ErrorMessage message={error} />
  if (!chart || !data.data) {
    if (chart?.chart.type === 'number') {
      return (
        <div role='status' aria-label='Loading metric'>
          <Skeleton className='my-2 h-9 w-28' />
        </div>
      )
    }
    if (chart?.chart.type === 'table') {
      return (
        <div
          role='status'
          aria-label='Loading table'
          className='max-h-80 overflow-hidden'
        >
          <Table>
            <TableHeader>
              <TableRow>
                {['w-28', 'w-20', 'w-24'].map((width, index) => (
                  <TableHead key={index}>
                    <Skeleton className={`h-3.5 ${width}`} />
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {Array.from({ length: 4 }, (_, rowIndex) => (
                <TableRow key={rowIndex}>
                  {['w-36', 'w-16', 'w-20'].map((width, cellIndex) => (
                    <TableCell key={cellIndex}>
                      <Skeleton className={`h-3.5 ${width}`} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )
    }
    return <Skeleton className='h-64 w-full' aria-label='Loading chart' />
  }
  return (
    <div className='flex flex-col gap-1'>
      {data.data.result.truncated && (
        <p className='text-xs text-muted-foreground'>Showing the first 500 rows.</p>
      )}
      <HqChartBody chart={chart} result={data.data.result} />
    </div>
  )
}

/** The `hq-chart` fenced block inside a page: its text is the chart id. */
export function HqChartBlock(props: { code: string }) {
  const chartId = props.code.trim().split('\n')[0]?.trim() ?? ''
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(chartId))
    return (
      <p className='text-sm text-muted-foreground'>
        Write a chart id in this block, such as errors-by-day.
      </p>
    )
  return (
    <div className='flex flex-col gap-2 rounded-lg border bg-card p-3'>
      <HqChartTitle chartId={chartId} />
      <HqChart chartId={chartId} />
    </div>
  )
}

function HqChartTitle(props: { chartId: string }) {
  const { data } = useApiResource<{ chart: HqChartSpec }>({
    path: `/api/hq/charts/${props.chartId}`,
    events: HQ_EVENTS,
  })
  return <p className='text-sm font-medium'>{data?.chart.title ?? props.chartId}</p>
}
