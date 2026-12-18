import type { HqChartSpec } from '../../../../schemas/hq.schema'

/** The charts a new HQ dashboard starts with: errors and event volume. */
export function defaultHqCharts(): {
  charts: { chart: HqChartSpec; size: 'sm' | 'md' | 'lg' }[]
} {
  return {
    charts: [
      {
        size: 'sm',
        chart: {
          id: 'errors-today',
          title: 'Errors today',
          description: '$exception events since midnight',
          query:
            "SELECT count() AS errors FROM events WHERE event = '$exception' AND timestamp >= today()",
          chart: { type: 'number', y: ['errors'] },
        },
      },
      {
        size: 'md',
        chart: {
          id: 'errors-by-day',
          title: 'Errors by day',
          description: 'Last 14 days',
          query:
            "SELECT toDate(timestamp) AS day, count() AS errors FROM events WHERE event = '$exception' AND timestamp > now() - INTERVAL 14 DAY GROUP BY day ORDER BY day",
          chart: { type: 'bar', x: 'day', y: ['errors'] },
        },
      },
      {
        size: 'lg',
        chart: {
          id: 'top-errors',
          title: 'Top errors',
          description: 'Most frequent exceptions over 7 days',
          query:
            "SELECT properties.$exception_types[1] AS type, properties.$exception_values[1] AS message, count() AS occurrences, max(timestamp) AS last_seen FROM events WHERE event = '$exception' AND timestamp > now() - INTERVAL 7 DAY GROUP BY type, message ORDER BY occurrences DESC LIMIT 20",
          chart: { type: 'table' },
        },
      },
      {
        size: 'md',
        chart: {
          id: 'event-volume',
          title: 'Event volume',
          description: 'All events, last 30 days',
          query:
            'SELECT toDate(timestamp) AS day, count() AS events FROM events WHERE timestamp > now() - INTERVAL 30 DAY GROUP BY day ORDER BY day',
          chart: { type: 'area', x: 'day', y: ['events'] },
        },
      },
    ],
  }
}
