import { PlusIcon, Trash2Icon } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '../../../../components/ui/alert'
import { Button } from '../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../components/ui/card'
import { Field, FieldDescription } from '../../../../components/ui/field'
import { Input } from '../../../../components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../components/ui/select'
import { Textarea } from '../../../../components/ui/textarea'
import type { ProjectConfigView } from '../../../../schemas/projectConfig.schema'
import type {
  FormSnapshot,
  EnvRow,
  AgentWorktreesChoice,
} from '../projectConfigForm/projectConfigForm'
import {
  ConfigSaveErrorAlert,
  OptionalFieldLabel,
} from '../ConfigFieldParts/ConfigFieldParts'

type FormProps = {
  form: FormSnapshot
  setField: <K extends keyof FormSnapshot>(key: K, value: FormSnapshot[K]) => void
}

function EnvRowsField(props: {
  envRows: EnvRow[]
  setEnvRows: (rows: EnvRow[]) => void
}) {
  const { envRows, setEnvRows } = props
  return (
    <Field>
      <OptionalFieldLabel label='Environment variables' />
      <FieldDescription>
        Values from the config file are not shown. Leave a value blank to keep the current
        secret; clear the value to remove a key on save.
      </FieldDescription>
      <div className='flex flex-col gap-2'>
        {envRows.map((row, index) => (
          <div key={`env-${index}`} className='flex flex-wrap items-center gap-2'>
            <Input
              aria-label={`Environment variable ${index + 1} name`}
              className='min-w-32 flex-1 border-border bg-background dark:border-input dark:bg-input/30'
              value={row.key}
              placeholder='VAR_NAME'
              onChange={(event) => {
                const next = [...envRows]
                next[index] = { ...row, key: event.target.value }
                setEnvRows(next)
              }}
            />
            <Input
              aria-label={`Environment variable ${index + 1} value`}
              className='min-w-40 flex-[2] border-border bg-background dark:border-input dark:bg-input/30'
              value={row.value}
              placeholder='Leave blank to keep existing'
              onChange={(event) => {
                const next = [...envRows]
                next[index] = { ...row, value: event.target.value }
                setEnvRows(next)
              }}
            />
            <Button
              type='button'
              variant='outline'
              size='icon-sm'
              aria-label='Remove environment variable'
              onClick={() =>
                setEnvRows(envRows.filter((_, rowIndex) => rowIndex !== index))
              }
            >
              <Trash2Icon className='size-4' />
            </Button>
          </div>
        ))}
        <Button
          type='button'
          variant='outline'
          size='sm'
          className='w-fit'
          onClick={() => setEnvRows([...envRows, { key: '', value: '' }])}
        >
          <PlusIcon data-icon='inline-start' className='size-4' />
          Add variable
        </Button>
      </div>
    </Field>
  )
}

export function PreviewConfigCard(
  props: FormProps & {
    file?: string | null
    defaultPort: number | null
    npmScripts?: { name: string; command: string }[]
    saveError?: string
  },
) {
  const { form, setField, defaultPort } = props
  return (
    <Card>
      <CardHeader>
        <CardTitle>Preview</CardTitle>
        <CardDescription>
          Maps to <code className='text-xs'>preview</code> in{' '}
          <code className='text-xs'>{props.file ?? 'agent-center.config.ts'}</code>. Set
          only one runner: npm script or command with args.
        </CardDescription>
      </CardHeader>
      <CardContent className='flex flex-col gap-4'>
        {props.saveError ? <ConfigSaveErrorAlert message={props.saveError} /> : null}
        <Field>
          <OptionalFieldLabel htmlFor='preview-npm-script' label='Npm script' />
          <Input
            id='preview-npm-script'
            className='border-border bg-background dark:border-input dark:bg-input/30'
            value={form.npmScript}
            placeholder='dev'
            options={(props.npmScripts ?? []).map((entry) => ({
              value: entry.name,
              description: entry.command,
            }))}
            onChange={(event) => setField('npmScript', event.target.value)}
          />
          <FieldDescription>
            Runs <code className='text-xs'>npm run &lt;script&gt;</code> in the main
            checkout.
          </FieldDescription>
        </Field>
        <Field>
          <OptionalFieldLabel htmlFor='preview-command' label='Command' />
          <Input
            id='preview-command'
            className='border-border bg-background dark:border-input dark:bg-input/30'
            value={form.command}
            placeholder='npm'
            onChange={(event) => setField('command', event.target.value)}
          />
        </Field>
        <Field>
          <OptionalFieldLabel htmlFor='preview-args' label='Args' />
          <Textarea
            id='preview-args'
            className='min-h-28 font-mono text-xs'
            value={form.argsText}
            placeholder={'run\ndev:nextjs\n--\n-p\n{port}'}
            onChange={(event) => setField('argsText', event.target.value)}
          />
          <FieldDescription>
            One argument per line. Use {'{port}'} for the preview port.
          </FieldDescription>
        </Field>
        <Field>
          <OptionalFieldLabel htmlFor='preview-port' label='Port' />
          <Input
            id='preview-port'
            type='number'
            min={1}
            max={65535}
            inputMode='numeric'
            className='border-border bg-background dark:border-input dark:bg-input/30'
            value={form.port}
            placeholder={defaultPort !== null ? String(defaultPort) : '8081'}
            disabled={defaultPort === null}
            onChange={(event) => setField('port', event.target.value)}
          />
          <FieldDescription>
            Browser address for the main checkout. Omit from the file when it matches the
            project default ({defaultPort ?? 'unavailable'}).
          </FieldDescription>
        </Field>
        <Field>
          <OptionalFieldLabel htmlFor='preview-env-file' label='Env file' />
          <Input
            id='preview-env-file'
            className='border-border bg-background dark:border-input dark:bg-input/30'
            value={form.envFile}
            placeholder='.env.local'
            onChange={(event) => setField('envFile', event.target.value)}
          />
        </Field>
        <EnvRowsField
          envRows={form.envRows}
          setEnvRows={(rows) => setField('envRows', rows)}
        />
      </CardContent>
    </Card>
  )
}

export function FeaturesConfigCard(props: FormProps & { saveError?: string }) {
  const { form, setField } = props
  return (
    <Card>
      <CardHeader>
        <CardTitle>Features</CardTitle>
        <CardDescription>
          Maps to <code className='text-xs'>features</code> in{' '}
          <code className='text-xs'>agent-center.config.ts</code>.
        </CardDescription>
      </CardHeader>
      <CardContent className='flex flex-col gap-4'>
        {props.saveError ? <ConfigSaveErrorAlert message={props.saveError} /> : null}
        <Field>
          <OptionalFieldLabel htmlFor='features-path' label='Path' />
          <Input
            id='features-path'
            className='border-border bg-background dark:border-input dark:bg-input/30'
            value={form.featuresPath}
            placeholder='features'
            onChange={(event) => setField('featuresPath', event.target.value)}
          />
          <FieldDescription>Relative to the project root.</FieldDescription>
        </Field>
      </CardContent>
    </Card>
  )
}

export function WorkspacesConfigCard(props: FormProps & { saveError?: string }) {
  const { form, setField } = props
  return (
    <Card>
      <CardHeader>
        <CardTitle>Workspaces</CardTitle>
        <CardDescription>
          Maps to <code className='text-xs'>workspaces</code> in{' '}
          <code className='text-xs'>agent-center.config.ts</code>.
        </CardDescription>
      </CardHeader>
      <CardContent className='flex flex-col gap-4'>
        {props.saveError ? <ConfigSaveErrorAlert message={props.saveError} /> : null}
        <Field>
          <OptionalFieldLabel
            htmlFor='workspaces-agent-worktrees'
            label='Agent worktrees'
          />
          <Select
            value={form.agentWorktrees}
            onValueChange={(value) =>
              setField('agentWorktrees', value as AgentWorktreesChoice)
            }
          >
            <SelectTrigger id='workspaces-agent-worktrees' className='w-full sm:w-96'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='unset'>Unset (omit from config)</SelectItem>
              <SelectItem value='on'>Enabled</SelectItem>
              <SelectItem value='off'>Disabled</SelectItem>
            </SelectContent>
          </Select>
          <FieldDescription>
            When enabled, agents use isolated git worktrees under the project.
          </FieldDescription>
        </Field>
      </CardContent>
    </Card>
  )
}

export function ConfigSaveBar(props: {
  actionError: string
  dirty: boolean
  saving: boolean
  save: () => void
}) {
  const { actionError, dirty, saving, save } = props
  return (
    <div
      className='pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center p-4'
      aria-live='polite'
    >
      <div className='pointer-events-auto flex w-full max-w-md flex-col gap-2 rounded-xl border border-border bg-background/95 px-4 py-3 shadow-lg backdrop-blur supports-backdrop-filter:bg-background/80'>
        {actionError ? <ConfigSaveErrorAlert message={actionError} /> : null}
        <p className='text-pretty text-center text-xs text-muted-foreground'>
          Writes all sections of the config file together.
        </p>
        <Button
          type='button'
          size='sm'
          className='self-center'
          disabled={!dirty || saving}
          onClick={save}
        >
          {saving ? 'Saving…' : 'Save project configuration'}
        </Button>
      </div>
    </div>
  )
}

export function ConfigNotices(props: { data?: ProjectConfigView }) {
  const { data } = props
  return (
    <>
      {data?.warnings.map((warning) => (
        <Alert key={warning}>
          <AlertTitle>Configuration warning</AlertTitle>
          <AlertDescription>{warning}</AlertDescription>
        </Alert>
      ))}
      {data?.diagnostics.map((diagnostic, index) => (
        <Alert
          key={`${diagnostic.code}-${diagnostic.file}-${index}`}
          variant='destructive'
        >
          <AlertTitle>
            {diagnostic.file}
            {diagnostic.line ? `:${diagnostic.line}` : ''}
          </AlertTitle>
          <AlertDescription>{diagnostic.message}</AlertDescription>
        </Alert>
      ))}
    </>
  )
}
