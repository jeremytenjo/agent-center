import type { FeatureDetailView } from '@agent-center/core/presentation/buildFeatureViews/buildFeatureViews'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@agent-center/components/ui/table'
import { Section } from '@agent-center/components/ui/Ui'

import { FlowDiagram } from './FlowDiagram'

export function FlowDetails(props: { data: FeatureDetailView }) {
  const stepCount = props.data.feature.flows.reduce(
    (count, flow) => count + flow.steps.length,
    0,
  )

  return (
    <div className='grid items-start gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]'>
      <Section title='Flow diagram' action={`${props.data.feature.flows.length} flow(s)`}>
        <FlowDiagram feature={props.data.feature} />
      </Section>

      <Section title='All flow steps' action={`${stepCount} step(s)`}>
        <Table className='table-fixed text-xs'>
          <TableHeader>
            <TableRow>
              <TableHead className='w-[72px]'>Flow</TableHead>
              <TableHead className='w-[150px]'>Transition</TableHead>
              <TableHead>Label and condition</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {props.data.feature.flows.flatMap((flow) =>
              flow.steps.map((step, index) => (
                <TableRow key={`${flow.id}-${index}`}>
                  <TableCell className='font-mono text-xs'>{flow.id}</TableCell>
                  <TableCell className='whitespace-normal break-words font-mono text-xs'>
                    {step.from} → {step.to}
                  </TableCell>
                  <TableCell className='whitespace-normal break-words'>
                    <div>{step.label ?? '—'}</div>
                    {step.condition ? (
                      <div className='mt-0.5 text-xs text-muted-foreground'>
                        {step.condition}
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              )),
            )}
          </TableBody>
        </Table>
      </Section>
    </div>
  )
}
