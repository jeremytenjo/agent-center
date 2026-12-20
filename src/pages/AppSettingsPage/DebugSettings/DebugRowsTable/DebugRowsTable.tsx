import { Card, CardContent } from '../../../../components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../components/ui/table'
import { Badge, formatStatusLabel } from '../../../../components/ui/Ui'
import { Button } from '../../../../components/ui/button'
import type { DebugAction, DebugRow } from '../../../../schemas/debug.schema'

/** A more compact comparison of terminal resources on wide layouts. */
export function DebugRowsTable(props: {
  rows: DebugRow[]
  actionLabels: Record<DebugAction, string>
  onAction: (action: DebugAction, row: DebugRow) => void
}) {
  const columns = [
    ...new Set(props.rows.flatMap((row) => row.fields.map((field) => field.label))),
  ].filter((field) => field !== 'Terminated')
  return (
    <Card className='hidden gap-0 py-0 @[850px]:block'>
      <CardContent className='p-0'>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Process</TableHead>
              <TableHead>Status</TableHead>
              {columns.map((column) => (
                <TableHead key={column}>{column}</TableHead>
              ))}
              <TableHead>
                <span className='sr-only'>Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {props.rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className='max-w-44 truncate font-medium' title={row.title}>
                  {row.title}
                </TableCell>
                <TableCell>
                  {row.status && (
                    <Badge tone={row.tone === 'warning' ? 'warn' : row.tone}>
                      {formatStatusLabel(row.status)}
                    </Badge>
                  )}
                </TableCell>
                {columns.map((column) => (
                  <TableCell
                    key={column}
                    className='max-w-40 truncate tabular-nums'
                    title={row.fields.find((field) => field.label === column)?.value}
                  >
                    {row.fields.find((field) => field.label === column)?.value ?? '—'}
                  </TableCell>
                ))}
                <TableCell>
                  {row.actions?.map((action) => (
                    <Button
                      key={action}
                      variant='outline'
                      size='sm'
                      onClick={() => props.onAction(action, row)}
                    >
                      {props.actionLabels[action]}
                    </Button>
                  ))}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
