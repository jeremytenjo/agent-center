import { useEffect, useState } from 'react'
import useSWR, { mutate } from 'swr'

import { Alert, AlertDescription, AlertTitle } from '../../../components/ui/alert'
import { Button } from '../../../components/ui/button'
import { ErrorMessage } from '../../../components/ui/ErrorMessage/ErrorMessage'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card'
import { Field, FieldLabel } from '../../../components/ui/field'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select'
import { apiGet, apiPost } from '../../../utils/api/api/api'
import { desktopBridge } from '../../../utils/host/host/host'

export type ProviderSourceView = {
  scope: 'global' | 'project'
  globalAvailable: boolean
  source: { type: 'global' } | { type: 'own' } | { type: 'project'; path: string }
  explicit: boolean
  providerRoot: string
  usesGlobal: boolean
  /** Providers connected on the accounts this project uses. */
  connectedProviders: number
  /** The project has its own provider settings saved, even while it uses others. */
  ownSettingsSaved: boolean
  /** Defaults this project sets itself instead of inheriting them. */
  overriddenDefaults: string[]
}

export const providerSourceKey = '/api/provider-source'

export function useProviderSource(props: { enabled?: boolean } = {}) {
  const result = useSWR<ProviderSourceView>(
    props.enabled === false ? null : providerSourceKey,
    (path: string) => apiGet<ProviderSourceView>({ path }),
  )
  const { mutate: refresh } = result
  // Adding or removing a provider changes how many the accounts have connected.
  useEffect(() => {
    if (props.enabled === false) return
    const onChanged = (): void => void refresh()
    window.addEventListener('agent-models-changed', onChanged)
    return () => window.removeEventListener('agent-models-changed', onChanged)
  }, [props.enabled, refresh])
  return result
}

const sourceValue = (props: { source: ProviderSourceView['source'] }): string =>
  props.source.type === 'project' ? `project:${props.source.path}` : props.source.type

/** Chooses where this project's AI provider accounts come from. */
export function ProviderSourceSettings() {
  const { data, error: loadError } = useProviderSource()
  const { data: projects } = useSWR('desktop:projects', async () =>
    desktopBridge()?.listProjects(),
  )
  const { data: workspaces } = useSWR<{ workspaces: { path: string; main: boolean }[] }>(
    '/api/project/workspaces',
    (path: string) => apiGet<{ workspaces: { path: string; main: boolean }[] }>({ path }),
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  if (!data || data.scope === 'global') return null
  const projectPath = workspaces?.workspaces.find((workspace) => workspace.main)?.path
  const others = (projects?.projects ?? []).filter(
    (project) => project.available && project.path !== projectPath,
  )
  const current = sourceValue({ source: data.source })
  const sharedName =
    data.source.type === 'project'
      ? (others.find((project) =>
          data.source.type === 'project' ? project.path === data.source.path : false,
        )?.name ?? data.source.path)
      : ''

  return (
    <Card>
      <CardHeader>
        <CardTitle>Provider accounts</CardTitle>
        <CardDescription className='text-pretty'>
          Use the Agent Center accounts, share another project&apos;s accounts, or add
          accounts for this project only. Default models stay with this project.
        </CardDescription>
      </CardHeader>
      <CardContent className='flex flex-col gap-4'>
        <Field data-invalid={Boolean(error || loadError)}>
          <FieldLabel>Accounts used by this project</FieldLabel>
          <Select
            value={current}
            disabled={saving}
            onValueChange={(value) => {
              if (value === current) return
              const source =
                value === 'global' || value === 'own'
                  ? { type: value }
                  : { type: 'project', path: value.slice('project:'.length) }
              setSaving(true)
              setError('')
              void apiPost<unknown>({ path: providerSourceKey, body: source })
                .then(() =>
                  mutate(
                    (key) =>
                      typeof key === 'string' &&
                      (key.startsWith('/api/provider-source') ||
                        key.startsWith('/api/agent-models') ||
                        key.startsWith('/api/codex-accounts') ||
                        key.startsWith('/api/claude-account')),
                  ),
                )
                .catch((failure: unknown) =>
                  setError(failure instanceof Error ? failure.message : String(failure)),
                )
                .finally(() => setSaving(false))
            }}
          >
            <SelectTrigger className='w-full sm:w-96' aria-label='Provider accounts'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {data.globalAvailable ? (
                  <SelectItem value='global'>Agent Center accounts</SelectItem>
                ) : null}
                <SelectItem value='own'>This project&apos;s own accounts</SelectItem>
              </SelectGroup>
              {others.length || data.source.type === 'project' ? (
                <SelectGroup>
                  <SelectLabel>Share with a project</SelectLabel>
                  {data.source.type === 'project' &&
                  !others.some((project) =>
                    data.source.type === 'project'
                      ? project.path === data.source.path
                      : false,
                  ) ? (
                    <SelectItem value={current}>{sharedName}</SelectItem>
                  ) : null}
                  {others.map((project) => (
                    <SelectItem key={project.path} value={`project:${project.path}`}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ) : null}
            </SelectContent>
          </Select>
          {error || loadError ? (
            <ErrorMessage
              message={
                error ||
                (loadError instanceof Error ? loadError.message : String(loadError))
              }
            />
          ) : null}
        </Field>
        <SharedProvidersNotice data={data} sharedName={sharedName} />
      </CardContent>
    </Card>
  )
}

function SharedProvidersNotice(props: { data: ProviderSourceView; sharedName: string }) {
  const { data, sharedName } = props
  if (data.source.type === 'own') return null
  if (data.connectedProviders === 0) {
    return (
      <Alert variant='warning'>
        <AlertTitle>
          {data.source.type === 'global'
            ? 'Agent Center has no AI providers yet'
            : `${sharedName} has no AI providers yet`}
        </AlertTitle>
        <AlertDescription className='flex flex-col items-start gap-3 text-pretty'>
          <span>
            Agents in this project cannot run until these accounts have a provider. Add
            one below to share it, or choose this project&apos;s own accounts.
          </span>
          {data.ownSettingsSaved ? (
            <span>
              This project has its own providers saved from before. Choose This
              project&apos;s own accounts above to use them again.
            </span>
          ) : null}
          {data.source.type === 'global' ? (
            <Button asChild size='sm' variant='outline'>
              <a href='#/settings/ai-providers'>Open Agent Center Settings</a>
            </Button>
          ) : null}
        </AlertDescription>
      </Alert>
    )
  }
  return (
    <Alert>
      <AlertDescription className='text-pretty'>
        {data.source.type === 'global' ? (
          <>
            Providers below are the Agent Center accounts, also managed in Agent Center
            settings. Changes here apply to every project that uses them.
            {data.ownSettingsSaved
              ? ' This project also has its own providers saved; choose this project’s own accounts to use them.'
              : ''}
          </>
        ) : (
          <>
            Providers below belong to {sharedName}. Changes here apply to every project
            that shares them.
          </>
        )}
      </AlertDescription>
    </Alert>
  )
}
