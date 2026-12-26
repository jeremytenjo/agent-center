import { useState } from 'react'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../components/ui/card'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Field, FieldDescription, FieldLabel } from '../../../../components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../components/ui/select'
import { apiPost } from '../../../../utils/api/api/api'
import { dispatchWorkspaceProjectFileChanged } from '../../../../modules/workspace/lib/workspaceProjectFile/workspaceProjectFile'
import {
  AUTONOMY_LABELS,
  autonomyChoiceSchema,
  autonomyKindSchema,
  type AutonomyChoice,
  type AutonomyKind,
} from '../../../../schemas/autonomy.schema'

const KIND_HINTS: Record<AutonomyKind, string> = {
  plan: 'Signing off the plan and its sections, with the rubrics they cover.',
  rubrics: 'Approving rubrics outside a plan approval.',
  decisions: 'Accepting or rejecting proposed decisions.',
  questions: 'Answering open questions with the proposed answer.',
  scope: 'Adding files no other task owns to a task during implementation.',
  reopen: 'Reopening finished work that a plan change invalidated.',
  merge: 'Approving and merging verified work into local main.',
}

/**
 * Who decides each kind of feature-workflow approval: the person, or the
 * feature's agents. Saved straight to `features.autonomy`.
 */
export function AutonomyConfigCard(props: {
  autonomy: Record<AutonomyKind, AutonomyChoice> | undefined
  disabled: boolean
  onSaved: () => Promise<void>
}) {
  const [saving, setSaving] = useState<AutonomyKind | null>(null)
  const [error, setError] = useState<string | null>(null)
  const save = async (kind: AutonomyKind, choice: AutonomyChoice): Promise<void> => {
    setSaving(kind)
    setError(null)
    try {
      const saved = await apiPost<{ ok: true; file: string }>({
        path: '/api/project/config',
        body: { features: { autonomy: { [kind]: choice } } },
      })
      dispatchWorkspaceProjectFileChanged(saved.file)
      await props.onSaved()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSaving(null)
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Approvals</CardTitle>
        <CardDescription>
          Maps to <code className='text-xs'>features.autonomy</code>. Choose what feature
          agents may decide on their own. Anything left to you shows up in the agent chat
          with buttons, where you can also hand a single item to the agent.
        </CardDescription>
      </CardHeader>
      <CardContent className='grid gap-4 sm:grid-cols-2'>
        {autonomyKindSchema.options.map((kind) => (
          <Field key={kind}>
            <FieldLabel htmlFor={`autonomy-${kind}`}>{AUTONOMY_LABELS[kind]}</FieldLabel>
            <Select
              value={props.autonomy?.[kind] ?? 'human'}
              disabled={props.disabled || saving !== null || !props.autonomy}
              onValueChange={(value) =>
                void save(kind, autonomyChoiceSchema.parse(value))
              }
            >
              <SelectTrigger
                id={`autonomy-${kind}`}
                className='border-border bg-background dark:border-input dark:bg-input/30'
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='human'>I decide</SelectItem>
                <SelectItem value='agent'>Agents decide</SelectItem>
              </SelectContent>
            </Select>
            <FieldDescription>{KIND_HINTS[kind]}</FieldDescription>
          </Field>
        ))}
        {error ? (
          <div className='sm:col-span-2'>
            <ErrorMessage size='sm' message={error} />
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
