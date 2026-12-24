import { useEffect, useState } from 'react'

import { Button } from '../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { Field, FieldDescription, FieldLabel } from '../../../../components/ui/field'
import { Input } from '../../../../components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../components/ui/select'
import { Textarea } from '../../../../components/ui/textarea'
import {
  hqChartSpecSchema,
  type HqChartSpec,
  type HqQueryResult,
} from '../../../../schemas/hq.schema'
import { HqChartBody } from '../HqChart/HqChart'
import { runHqQuery, saveHqChart } from '../utils/hqApi/hqApi'

const TYPES: { id: HqChartSpec['chart']['type']; label: string }[] = [
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
  { id: 'bar', label: 'Bar' },
  { id: 'pie', label: 'Pie' },
  { id: 'number', label: 'Number' },
  { id: 'table', label: 'Table' },
]

const slugOf = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'chart'

type Form = {
  id: string
  title: string
  description: string
  query: string
  type: HqChartSpec['chart']['type']
  x: string
  y: string
}

const formOf = (chart?: HqChartSpec): Form => ({
  id: chart?.id ?? '',
  title: chart?.title ?? '',
  description: chart?.description ?? '',
  query: chart?.query ?? '',
  type: chart?.chart.type ?? 'line',
  x: chart?.chart.x ?? '',
  y: chart?.chart.y?.join(', ') ?? '',
})

/** The chart spec a form describes, or the first problems with it. */
function parseChartForm(props: { form: Form }): {
  chart: HqChartSpec | null
  error: string
} {
  const { form } = props
  const parsed = hqChartSpecSchema.safeParse({
    id: form.id || slugOf(form.title),
    title: form.title,
    ...(form.description.trim() ? { description: form.description.trim() } : {}),
    query: form.query,
    chart: {
      type: form.type,
      ...(form.x.trim() ? { x: form.x.trim() } : {}),
      ...(form.y.trim()
        ? {
            y: form.y
              .split(',')
              .map((item) => item.trim())
              .filter(Boolean),
          }
        : {}),
    },
  })
  if (parsed.success) return { chart: parsed.data, error: '' }
  return {
    chart: null,
    error: parsed.error.issues
      .slice(0, 2)
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; '),
  }
}

/** How the chart draws its query's columns. */
function ChartDrawingFields(props: {
  form: Form
  onChange: (patch: Partial<Form>) => void
}) {
  return (
    <div className='grid gap-3 sm:grid-cols-3'>
      <Field>
        <FieldLabel>Chart type</FieldLabel>
        <Select
          value={props.form.type}
          onValueChange={(value) => props.onChange({ type: value as Form['type'] })}
        >
          <SelectTrigger aria-label='Chart type'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TYPES.map((type) => (
              <SelectItem key={type.id} value={type.id}>
                {type.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field>
        <FieldLabel htmlFor='hq-chart-x'>X / label column</FieldLabel>
        <Input
          id='hq-chart-x'
          placeholder='day'
          value={props.form.x}
          onChange={(event) => props.onChange({ x: event.target.value })}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor='hq-chart-y'>Value columns</FieldLabel>
        <Input
          id='hq-chart-y'
          placeholder='events, users'
          value={props.form.y}
          onChange={(event) => props.onChange({ y: event.target.value })}
        />
      </Field>
    </div>
  )
}

/** Creates or edits a chart spec, with a preview of its query. */
export function HqChartEditor(props: {
  open: boolean
  chart?: HqChartSpec
  onOpenChange: (open: boolean) => void
  onSaved: (chart: HqChartSpec) => void
}) {
  const [form, setForm] = useState<Form>(() => formOf(props.chart))
  const [preview, setPreview] = useState<HqQueryResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!props.open) return
    setForm(formOf(props.chart))
    setPreview(null)
    setError(null)
  }, [props.open, props.chart])

  const spec = (): HqChartSpec | null => {
    const parsed = parseChartForm({ form })
    if (parsed.chart) return parsed.chart
    setError(parsed.error)
    return null
  }

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  const set = (patch: Partial<Form>) => setForm((previous) => ({ ...previous, ...patch }))
  const draft = preview ? spec() : null

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className='max-h-[90vh] overflow-y-auto sm:max-w-2xl'>
        <DialogHeader>
          <DialogTitle>{props.chart ? 'Edit chart' : 'New chart'}</DialogTitle>
          <DialogDescription>
            A chart is a HogQL query and how to draw its columns. It is saved in
            hq/charts/.
          </DialogDescription>
        </DialogHeader>
        <div className='flex flex-col gap-3'>
          <Field>
            <FieldLabel htmlFor='hq-chart-title'>Title</FieldLabel>
            <Input
              id='hq-chart-title'
              value={form.title}
              onChange={(event) => set({ title: event.target.value })}
            />
            {!props.chart && (
              <FieldDescription>Id: {form.id || slugOf(form.title)}</FieldDescription>
            )}
          </Field>
          <Field>
            <FieldLabel htmlFor='hq-chart-description'>Description</FieldLabel>
            <Input
              id='hq-chart-description'
              value={form.description}
              onChange={(event) => set({ description: event.target.value })}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor='hq-chart-query'>HogQL query</FieldLabel>
            <Textarea
              id='hq-chart-query'
              className='min-h-28 font-mono text-xs'
              placeholder='SELECT toDate(timestamp) AS day, count() AS events FROM events WHERE timestamp > now() - INTERVAL 30 DAY GROUP BY day ORDER BY day'
              value={form.query}
              onChange={(event) => set({ query: event.target.value })}
            />
          </Field>
          <ChartDrawingFields form={form} onChange={set} />
          {error && (
            <p role='alert' className='text-sm text-destructive'>
              {error}
            </p>
          )}
          {preview && draft && (
            <div className='rounded-lg border p-3'>
              <HqChartBody chart={draft} result={preview} />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button
            variant='outline'
            disabled={busy || !form.query.trim()}
            onClick={() =>
              void run(async () => {
                const { result } = await runHqQuery({ query: form.query })
                setPreview(result)
              })
            }
          >
            Preview
          </Button>
          <Button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const chart = spec()
                if (!chart) return
                await saveHqChart({ chart })
                props.onSaved(chart)
                props.onOpenChange(false)
              })
            }
          >
            Save chart
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
