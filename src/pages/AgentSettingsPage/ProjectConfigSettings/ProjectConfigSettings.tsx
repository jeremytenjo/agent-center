import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react'
import useSWR, { mutate as mutateSwr } from 'swr'
import { FileCode2Icon, PlusIcon, RefreshCwIcon, Trash2Icon } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '../../../components/ui/alert'
import { Button } from '../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card'
import { Field, FieldDescription, FieldLabel } from '../../../components/ui/field'
import { Input } from '../../../components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select'
import { Skeleton } from '../../../components/ui/skeleton'
import { Textarea } from '../../../components/ui/textarea'
import type {
  ProjectConfigPatch,
  ProjectConfigView,
} from '../../../schemas/projectConfig.schema'
import { dispatchWorkspaceProjectFileChanged } from '@agent-center/modules/workspace/lib/workspaceProjectFile/workspaceProjectFile'
import { withAgentCenterParams } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { useProjectConfigFileChange } from '@agent-center/utils/project/useProjectConfigFileChange/useProjectConfigFileChange'
import { ProjectLogoSettings } from '../ProjectLogoSettings/ProjectLogoSettings'
import { apiGet, apiPost } from '@agent-center/utils/api/api/api'
import { desktopBridge } from '@agent-center/utils/host/host/host'

type EnvRow = { key: string; value: string }
type AgentWorktreesChoice = 'unset' | 'on' | 'off'

function OptionalFieldLabel(props: { htmlFor?: string; label: string }): ReactElement {
  return (
    <FieldLabel htmlFor={props.htmlFor}>
      {props.label} <span className='font-normal text-muted-foreground'>(optional)</span>
    </FieldLabel>
  )
}

type FormSnapshot = {
  npmScript: string
  command: string
  argsText: string
  port: string
  envFile: string
  envRows: EnvRow[]
  featuresPath: string
  agentWorktrees: AgentWorktreesChoice
  logoPath: string
}

const snapshotFromView = (data: ProjectConfigView): FormSnapshot => {
  const preview = data.config.preview
  const configuredPort = preview.port
  const port =
    configuredPort !== null
      ? String(configuredPort)
      : preview.defaultPort !== null
        ? String(preview.defaultPort)
        : ''
  const worktrees = data.config.workspaces.agentWorktrees
  return {
    npmScript: preview.npmScript ?? preview.script ?? '',
    command: preview.command ?? '',
    argsText: (preview.args ?? []).join('\n'),
    port,
    envFile: preview.envFile ?? '',
    envRows: preview.envKeys.map((key) => ({ key, value: '' })),
    featuresPath: data.config.features.path,
    agentWorktrees: worktrees === null ? 'unset' : worktrees ? 'on' : 'off',
    logoPath: data.config.project.logoPath ?? '',
  }
}

const argsFromText = (text: string): string[] | null => {
  const args = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  return args.length > 0 ? args : null
}

const envPatchFromRows = (
  rows: EnvRow[],
  baselineRows: EnvRow[],
): Record<string, string> | null => {
  const env: Record<string, string> = {}
  const baselineKeys = new Set(baselineRows.map((row) => row.key.trim()).filter(Boolean))
  for (const row of rows) {
    const key = row.key.trim()
    if (!key) continue
    const value = row.value.trim()
    if (value) env[key] = value
    else if (!baselineKeys.has(key)) continue
    else env[key] = ''
  }
  for (const row of baselineRows) {
    const key = row.key.trim()
    if (!key) continue
    if (!rows.some((entry) => entry.key.trim() === key)) env[key] = ''
  }
  return Object.keys(env).length > 0 ? env : null
}

const envRowsDirty = (rows: EnvRow[], baselineRows: EnvRow[]): boolean =>
  rows.length !== baselineRows.length ||
  rows.some(
    (row, index) =>
      row.key !== baselineRows[index]?.key || row.value !== baselineRows[index]?.value,
  )

type ConfigSaveErrorSection =
  | 'preview'
  | 'project'
  | 'features'
  | 'workspaces'
  | 'general'

const configSaveErrorSection = (message: string): ConfigSaveErrorSection => {
  const normalized = message.toLowerCase()
  if (
    normalized.includes('preview.') ||
    normalized.includes('preview ') ||
    normalized.includes('npm script') ||
    normalized.includes('runner')
  )
    return 'preview'
  if (normalized.includes('features.')) return 'features'
  if (normalized.includes('workspaces.')) return 'workspaces'
  if (
    normalized.includes('project.') ||
    normalized.includes('logo') ||
    normalized.includes('image path')
  )
    return 'project'
  return 'general'
}

const previewRunnerFromForm = (props: {
  npmScript: string
  command: string
  argsText: string
}): {
  npmScript: string | null
  command: string | null
  args: string[] | null
  error: string | null
} => {
  const npmScript = props.npmScript.trim() || null
  const args = argsFromText(props.argsText)
  const commandRaw = props.command.trim() || null
  const command = args ? commandRaw : null
  if (npmScript && command)
    return {
      npmScript,
      command,
      args,
      error: 'Set only one of preview.npmScript or preview.command.',
    }
  if (args && !command)
    return {
      npmScript,
      command,
      args,
      error: 'Set preview.command and preview.args together.',
    }
  return { npmScript, command, args, error: null }
}

function ConfigSaveErrorAlert(props: { message: string }): ReactElement {
  return (
    <Alert variant='destructive'>
      <AlertTitle>Could not save</AlertTitle>
      <AlertDescription className='text-pretty'>{props.message}</AlertDescription>
    </Alert>
  )
}

const snapshotsEqual = (left: FormSnapshot, right: FormSnapshot): boolean => {
  if (
    left.npmScript !== right.npmScript ||
    left.command !== right.command ||
    left.argsText !== right.argsText ||
    left.port !== right.port ||
    left.envFile !== right.envFile ||
    left.featuresPath !== right.featuresPath ||
    left.agentWorktrees !== right.agentWorktrees ||
    left.logoPath !== right.logoPath
  )
    return false
  if (left.envRows.length !== right.envRows.length) return false
  return left.envRows.every(
    (row, index) =>
      row.key === right.envRows[index]!.key && row.value === right.envRows[index]!.value,
  )
}

/** Reload and open actions for the Project Configuration tab header. */
export function ProjectConfigHeaderActions() {
  const { data, isLoading, mutate } = useSWR<ProjectConfigView>(
    '/api/project/config',
    (path: string) => apiGet<ProjectConfigView>({ path }),
  )
  const [reloading, setReloading] = useState(false)
  const configPath = data?.file ?? 'agent-center.config.ts'

  const reload = async (): Promise<void> => {
    setReloading(true)
    try {
      const next = await apiGet<ProjectConfigView>({
        path: '/api/project/config?refresh=1',
      })
      await mutate(next, false)
    } catch {
      // The config form below shows the load error.
    } finally {
      setReloading(false)
    }
  }

  const openInEditor = (): void => {
    const open = (): void => {
      window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
      window.dispatchEvent(
        new CustomEvent('workspace-open-file', { detail: { path: configPath } }),
      )
    }
    if (!desktopBridge()) {
      window.location.hash = withAgentCenterParams('#/')
      requestAnimationFrame(open)
      return
    }
    open()
  }

  return (
    <>
      <Button
        type='button'
        variant='outline'
        size='sm'
        disabled={isLoading || reloading}
        onClick={() => void reload()}
      >
        <RefreshCwIcon data-icon='inline-start' />
        Reload
      </Button>
      <Button type='button' variant='outline' size='sm' onClick={openInEditor}>
        <FileCode2Icon data-icon='inline-start' />
        Open config
      </Button>
    </>
  )
}

export function ProjectConfigSettings() {
  const { data, error, isLoading, mutate } = useSWR<ProjectConfigView>(
    '/api/project/config',
    (path: string) => apiGet<ProjectConfigView>({ path }),
  )
  const { data: npmScripts } = useSWR<{ scripts: { name: string; command: string }[] }>(
    '/api/project/npm-scripts',
    (path: string) => apiGet<{ scripts: { name: string; command: string }[] }>({ path }),
  )
  const baseline = useMemo(() => (data ? snapshotFromView(data) : null), [data])
  const defaultPort = data?.config.preview.defaultPort ?? null
  const [npmScript, setNpmScript] = useState('')
  const [command, setCommand] = useState('')
  const [argsText, setArgsText] = useState('')
  const [port, setPort] = useState('')
  const [envFile, setEnvFile] = useState('')
  const [envRows, setEnvRows] = useState<EnvRow[]>([])
  const [featuresPath, setFeaturesPath] = useState('')
  const [agentWorktrees, setAgentWorktrees] = useState<AgentWorktreesChoice>('unset')
  const [logoPath, setLogoPath] = useState('')
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    if (!baseline) return
    setNpmScript(baseline.npmScript)
    setCommand(baseline.command)
    setArgsText(baseline.argsText)
    setPort(baseline.port)
    setEnvFile(baseline.envFile)
    setEnvRows(baseline.envRows)
    setFeaturesPath(baseline.featuresPath)
    setAgentWorktrees(baseline.agentWorktrees)
    setLogoPath(baseline.logoPath)
  }, [baseline])

  const currentSnapshot: FormSnapshot = {
    npmScript,
    command,
    argsText,
    port,
    envFile,
    envRows,
    featuresPath,
    agentWorktrees,
    logoPath,
  }
  const dirty = baseline ? !snapshotsEqual(currentSnapshot, baseline) : false
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const savingRef = useRef(saving)
  savingRef.current = saving

  const refresh = useCallback(async (): Promise<void> => {
    const next = await apiGet<ProjectConfigView>({
      path: '/api/project/config?refresh=1',
    })
    await mutate(next, false)
    await Promise.all([
      mutateSwr('desktop:project-logo'),
      mutateSwr('desktop:project-logos'),
    ])
  }, [mutate])

  useProjectConfigFileChange(data?.file, () => {
    if (dirtyRef.current || savingRef.current) return
    void refresh()
  })

  const save = (): void => {
    void (async () => {
      if (!baseline) return
      const previewRunner = previewRunnerFromForm({ npmScript, command, argsText })
      if (previewRunner.error) {
        setActionError(previewRunner.error)
        return
      }

      setSaving(true)
      setActionError('')
      try {
        const portValue = Number(port.trim())
        let previewPort: number | null = null
        if (port.trim()) {
          if (!Number.isInteger(portValue) || portValue < 1 || portValue > 65535) {
            setActionError('Enter a port between 1 and 65535.')
            return
          }
          previewPort =
            defaultPort !== null && portValue === defaultPort ? null : portValue
        }

        const preview: NonNullable<ProjectConfigPatch['preview']> = {
          npmScript: previewRunner.npmScript,
          command: previewRunner.command,
          args: previewRunner.args,
          port: previewPort,
          envFile: envFile.trim() || null,
        }
        if (envRowsDirty(envRows, baseline.envRows)) {
          preview.env = envPatchFromRows(envRows, baseline.envRows)
        }

        const patch: ProjectConfigPatch = {
          preview,
          features: { path: featuresPath.trim() || null },
          workspaces: {
            agentWorktrees: agentWorktrees === 'unset' ? null : agentWorktrees === 'on',
          },
          project: { logoPath: logoPath.trim() || null },
        }

        const saved = await apiPost<{ ok: true; file: string }>({
          path: '/api/project/config',
          body: patch,
        })
        dispatchWorkspaceProjectFileChanged(saved.file)
        await refresh()
      } catch (failure) {
        setActionError(failure instanceof Error ? failure.message : String(failure))
      } finally {
        setSaving(false)
      }
    })()
  }

  if (isLoading && !data)
    return (
      <div
        className='flex flex-col gap-4 pb-28'
        role='status'
        aria-label='Loading settings'
      >
        <Card>
          <CardHeader>
            <Skeleton className='h-5 w-28' />
            <Skeleton className='h-4 w-72 max-w-full' />
          </CardHeader>
          <CardContent className='flex flex-col gap-4'>
            <div className='flex items-center gap-4'>
              <Skeleton className='size-14 shrink-0 rounded-xl' />
              <div className='flex flex-1 flex-col gap-2'>
                <Skeleton className='h-4 w-24' />
                <Skeleton className='h-9 w-full rounded-md' />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <Skeleton className='h-5 w-20' />
            <Skeleton className='h-4 w-96 max-w-full' />
          </CardHeader>
          <CardContent className='flex flex-col gap-4'>
            {[0, 1].map((item) => (
              <div key={item} className='flex flex-col gap-2'>
                <Skeleton className='h-4 w-24' />
                <Skeleton className='h-9 w-full rounded-md' />
              </div>
            ))}
            <div className='flex flex-col gap-2'>
              <Skeleton className='h-4 w-16' />
              <Skeleton className='h-28 w-full rounded-md' />
            </div>
            {[0, 1, 2].map((item) => (
              <div key={item} className='flex flex-col gap-2'>
                <Skeleton className='h-4 w-28' />
                <Skeleton className='h-9 w-full rounded-md' />
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <Skeleton className='h-5 w-24' />
            <Skeleton className='h-4 w-72 max-w-full' />
          </CardHeader>
          <CardContent className='flex flex-col gap-2'>
            <Skeleton className='h-4 w-16' />
            <Skeleton className='h-9 w-full rounded-md' />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <Skeleton className='h-5 w-28' />
            <Skeleton className='h-4 w-72 max-w-full' />
          </CardHeader>
          <CardContent className='flex flex-col gap-2'>
            <Skeleton className='h-4 w-28' />
            <Skeleton className='h-9 w-full rounded-md sm:w-96' />
          </CardContent>
        </Card>
      </div>
    )

  const saveErrorSection = actionError ? configSaveErrorSection(actionError) : null
  const showSaveErrorInPreview =
    actionError && (saveErrorSection === 'preview' || saveErrorSection === 'general')

  return (
    <div className='flex flex-col gap-4 pb-28'>
      {error ? (
        <Alert variant='destructive'>
          <AlertTitle>Could not load project configuration</AlertTitle>
          <AlertDescription>{String(error)}</AlertDescription>
        </Alert>
      ) : null}

      <ProjectLogoSettings
        logoPath={logoPath}
        onLogoPathChange={setLogoPath}
        disabled={Boolean(data?.diagnostics.length) || saving}
        saveError={saveErrorSection === 'project' ? actionError : undefined}
      />

      <Card>
        <CardHeader>
          <CardTitle>Preview</CardTitle>
          <CardDescription>
            Maps to <code className='text-xs'>preview</code> in{' '}
            <code className='text-xs'>{data?.file ?? 'agent-center.config.ts'}</code>. Set
            only one runner: npm script or command with args.
          </CardDescription>
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          {showSaveErrorInPreview ? <ConfigSaveErrorAlert message={actionError} /> : null}
          <Field>
            <OptionalFieldLabel htmlFor='preview-npm-script' label='Npm script' />
            <Input
              id='preview-npm-script'
              className='border-border bg-background dark:border-input dark:bg-input/30'
              value={npmScript}
              placeholder='dev'
              options={(npmScripts?.scripts ?? []).map((entry) => ({
                value: entry.name,
                description: entry.command,
              }))}
              onChange={(event) => setNpmScript(event.target.value)}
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
              value={command}
              placeholder='npm'
              onChange={(event) => setCommand(event.target.value)}
            />
          </Field>
          <Field>
            <OptionalFieldLabel htmlFor='preview-args' label='Args' />
            <Textarea
              id='preview-args'
              className='min-h-28 font-mono text-xs'
              value={argsText}
              placeholder={'run\ndev:nextjs\n--\n-p\n{port}'}
              onChange={(event) => setArgsText(event.target.value)}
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
              value={port}
              placeholder={defaultPort !== null ? String(defaultPort) : '8081'}
              disabled={defaultPort === null}
              onChange={(event) => setPort(event.target.value)}
            />
            <FieldDescription>
              Browser address for the main checkout. Omit from the file when it matches
              the project default ({defaultPort ?? 'unavailable'}).
            </FieldDescription>
          </Field>
          <Field>
            <OptionalFieldLabel htmlFor='preview-env-file' label='Env file' />
            <Input
              id='preview-env-file'
              className='border-border bg-background dark:border-input dark:bg-input/30'
              value={envFile}
              placeholder='.env.local'
              onChange={(event) => setEnvFile(event.target.value)}
            />
          </Field>
          <Field>
            <OptionalFieldLabel label='Environment variables' />
            <FieldDescription>
              Values from the config file are not shown. Leave a value blank to keep the
              current secret; clear the value to remove a key on save.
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Features</CardTitle>
          <CardDescription>
            Maps to <code className='text-xs'>features</code> in{' '}
            <code className='text-xs'>agent-center.config.ts</code>.
          </CardDescription>
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          {saveErrorSection === 'features' ? (
            <ConfigSaveErrorAlert message={actionError} />
          ) : null}
          <Field>
            <OptionalFieldLabel htmlFor='features-path' label='Path' />
            <Input
              id='features-path'
              className='border-border bg-background dark:border-input dark:bg-input/30'
              value={featuresPath}
              placeholder='features'
              onChange={(event) => setFeaturesPath(event.target.value)}
            />
            <FieldDescription>Relative to the project root.</FieldDescription>
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Workspaces</CardTitle>
          <CardDescription>
            Maps to <code className='text-xs'>workspaces</code> in{' '}
            <code className='text-xs'>agent-center.config.ts</code>.
          </CardDescription>
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          {saveErrorSection === 'workspaces' ? (
            <ConfigSaveErrorAlert message={actionError} />
          ) : null}
          <Field>
            <OptionalFieldLabel
              htmlFor='workspaces-agent-worktrees'
              label='Agent worktrees'
            />
            <Select
              value={agentWorktrees}
              onValueChange={(value) => setAgentWorktrees(value as AgentWorktreesChoice)}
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
    </div>
  )
}
