import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useSWR, { mutate as mutateSwr } from 'swr'
import type {
  ProjectConfigPatch,
  ProjectConfigView,
} from '../../../../schemas/projectConfig.schema'
import { dispatchWorkspaceProjectFileChanged } from '../../../../modules/workspace/lib/workspaceProjectFile/workspaceProjectFile'
import { useProjectConfigFileChange } from '../../../../utils/project/useProjectConfigFileChange/useProjectConfigFileChange'
import { apiGet, apiPost } from '../../../../utils/api/api/api'
import {
  snapshotFromView,
  type FormSnapshot,
  snapshotsEqual,
  previewRunnerFromForm,
  envRowsDirty,
  envPatchFromRows,
} from '../projectConfigForm/projectConfigForm'

const emptyForm: FormSnapshot = {
  npmScript: '',
  command: '',
  argsText: '',
  port: '',
  envFile: '',
  envRows: [],
  featuresPath: '',
  agentWorktrees: 'unset',
  logoPath: '',
}

/** The config patch the form describes, or why it cannot be saved. */
function configPatchFromForm(props: {
  form: FormSnapshot
  baseline: FormSnapshot
  defaultPort: number | null
}):
  | { patch: ProjectConfigPatch; error?: undefined }
  | { patch?: undefined; error: string } {
  const { form, baseline, defaultPort } = props
  const previewRunner = previewRunnerFromForm({
    npmScript: form.npmScript,
    command: form.command,
    argsText: form.argsText,
  })
  if (previewRunner.error) return { error: previewRunner.error }
  const portValue = Number(form.port.trim())
  let previewPort: number | null = null
  if (form.port.trim()) {
    if (!Number.isInteger(portValue) || portValue < 1 || portValue > 65535)
      return { error: 'Enter a port between 1 and 65535.' }
    previewPort = defaultPort !== null && portValue === defaultPort ? null : portValue
  }
  const preview: NonNullable<ProjectConfigPatch['preview']> = {
    npmScript: previewRunner.npmScript,
    command: previewRunner.command,
    args: previewRunner.args,
    port: previewPort,
    envFile: form.envFile.trim() || null,
  }
  if (envRowsDirty(form.envRows, baseline.envRows)) {
    preview.env = envPatchFromRows(form.envRows, baseline.envRows)
  }
  return {
    patch: {
      preview,
      features: { path: form.featuresPath.trim() || null },
      workspaces: {
        agentWorktrees:
          form.agentWorktrees === 'unset' ? null : form.agentWorktrees === 'on',
      },
      project: { logoPath: form.logoPath.trim() || null },
    },
  }
}

/** The project config, its editable form, and saving it back to the config file. */
export function useProjectConfigForm() {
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
  const [form, setForm] = useState<FormSnapshot>(emptyForm)
  const setField = <K extends keyof FormSnapshot>(key: K, value: FormSnapshot[K]) =>
    setForm((current) => ({ ...current, [key]: value }))
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState('')
  useEffect(() => {
    if (baseline) setForm(baseline)
  }, [baseline])

  const dirty = baseline ? !snapshotsEqual(form, baseline) : false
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
      const result = configPatchFromForm({ form, baseline, defaultPort })
      if (result.error !== undefined) {
        setActionError(result.error)
        return
      }
      setSaving(true)
      setActionError('')
      try {
        const saved = await apiPost<{ ok: true; file: string }>({
          path: '/api/project/config',
          body: result.patch,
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
  return {
    data,
    error,
    isLoading,
    npmScripts,
    defaultPort,
    form,
    setField,
    saving,
    actionError,
    dirty,
    save,
    refresh,
  }
}
