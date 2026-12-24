import { ArrowLeftIcon, ArrowRightIcon, MoreHorizontalIcon } from 'lucide-react'

import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../../components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../../components/ui/dropdown-menu'
import { cn } from 'cn'
import type { HqChartSpec, HqDashboard } from '../../../../../schemas/hq.schema'
import { HqChart } from '../../HqChart/HqChart'

type Widget = HqDashboard['widgets'][number]

const SPAN: Record<Widget['size'], string> = {
  sm: 'md:col-span-2',
  md: 'md:col-span-3',
  lg: 'md:col-span-6',
}

/** A chart on the dashboard, with its edit, size, order and remove menu. */
export function DashboardWidget(props: {
  chart: HqChartSpec
  widget: Widget
  index: number
  widgets: Widget[]
  onEdit: (chart: HqChartSpec) => void
  saveWidgets: (next: Widget[]) => Promise<void>
  move: (index: number, by: number) => void
  onDelete: (chart: HqChartSpec) => void
}) {
  const { chart, widget, index, widgets, saveWidgets, move } = props
  return (
    <Card key={chart.id} className={cn('min-w-0', SPAN[widget.size])}>
      <CardHeader>
        <CardTitle className='truncate'>{chart.title}</CardTitle>
        {chart.description && (
          <CardDescription className='truncate'>{chart.description}</CardDescription>
        )}
        <CardAction>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size='icon-sm'
                variant='ghost'
                aria-label={`${chart.title} options`}
              >
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end'>
              <DropdownMenuItem onSelect={() => props.onEdit(chart)}>
                Edit chart
              </DropdownMenuItem>
              {(['sm', 'md', 'lg'] as const).map((size) => (
                <DropdownMenuItem
                  key={size}
                  disabled={widget.size === size}
                  onSelect={() =>
                    void saveWidgets(
                      widgets.map((item) =>
                        item.chartId === chart.id ? { ...item, size } : item,
                      ),
                    )
                  }
                >
                  {size === 'sm' ? 'Small' : size === 'md' ? 'Medium' : 'Wide'}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem disabled={index === 0} onSelect={() => move(index, -1)}>
                <ArrowLeftIcon />
                Move earlier
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={index === widgets.length - 1}
                onSelect={() => move(index, 1)}
              >
                <ArrowRightIcon />
                Move later
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() =>
                  void saveWidgets(widgets.filter((item) => item.chartId !== chart.id))
                }
              >
                Remove from dashboard
              </DropdownMenuItem>
              <DropdownMenuItem
                variant='destructive'
                onSelect={() => props.onDelete(chart)}
              >
                Delete chart
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </CardAction>
      </CardHeader>
      <CardContent>
        <HqChart chartId={chart.id} chart={chart} />
      </CardContent>
    </Card>
  )
}
