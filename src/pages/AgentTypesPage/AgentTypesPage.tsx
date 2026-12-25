import { PlusIcon } from 'lucide-react'
import { AgentTypeEditor } from '../../modules/conversations/ui/AgentTypeEditor/AgentTypeEditor'
import { Alert, AlertDescription, AlertTitle } from '../../components/ui/alert'
import { EmptyState, ErrorState } from '../../components/ui/Ui'
import { Button } from '../../components/ui/button'
import { ErrorMessage } from '../../components/ui/ErrorMessage/ErrorMessage'
import type { AgentType } from '../../schemas/agentType.schema'
import { AgentTypeModelDefault } from './AgentTypeModelDefault/AgentTypeModelDefault'
import {
  useAgentTypeResources,
  useTypeFlags,
} from './useAgentTypeResources/useAgentTypeResources'
import { useAgentTypeActions } from './useAgentTypeActions/useAgentTypeActions'
import {
  AgentTypesSkeleton,
  BuiltInTypeCard,
  CustomTypeCard,
  DeleteTypeDialog,
  AgentTypesHeader,
} from './AgentTypesParts/AgentTypesParts'

/**
 * Agent types for one settings layer. In Agent Center settings (`global`) it
 * edits the types every project inherits; in a project it shows those
 * inherited types next to the project's own, and an edit there saves a
 * project override.
 */
export function AgentTypesPage(props: {
  scope?: 'global' | 'project'
  onSelectType?: (typeId: string) => void
}) {
  const global = props.scope === 'global'
  const scope = props.scope ?? 'project'
  const { typesResource, modelsResource } = useAgentTypeResources()
  const {
    editorOpen,
    setEditorOpen,
    editing,
    deleteTarget,
    setDeleteTarget,
    pendingId,
    actionError,
    setActionError,
    openNew,
    openEdit,
    toggleArchive,
    remove,
  } = useAgentTypeActions({ refresh: typesResource.refresh })

  const types = typesResource.data?.types ?? []
  const models = modelsResource.data?.models ?? []
  const builtInTypes = types.filter((type) => type.builtIn)
  const customTypes = types.filter((type) => !type.builtIn)
  const origins = typesResource.data?.origins ?? {}
  const canCreate = models.length > 0
  const { inherited, overrides, overriddenDefault } = useTypeFlags({ global, origins })
  // Custom types belong to one project; Agent Center defaults cover the built-in ones.
  const modelDefault = (type: AgentType) =>
    modelsResource.data && !type.archivedAt && (!global || type.builtIn) ? (
      <AgentTypeModelDefault
        type={type}
        settings={modelsResource.data}
        onSaved={modelsResource.refresh}
        onError={setActionError}
      />
    ) : null

  return (
    <div
      className={
        global
          ? 'flex w-full flex-col gap-6'
          : 'mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8'
      }
    >
      <AgentTypesHeader global={global} canCreate={canCreate} onNew={openNew} />

      {!canCreate && !modelsResource.loading ? (
        <Alert>
          <AlertTitle>No enabled models</AlertTitle>
          <AlertDescription>
            Configure at least one enabled model in Agent Center settings before creating
            an agent type.
          </AlertDescription>
        </Alert>
      ) : null}

      {actionError ? <ErrorMessage message={actionError} /> : null}

      {typesResource.error ? (
        <ErrorState message={typesResource.error} onRetry={typesResource.refresh} />
      ) : typesResource.loading && !typesResource.data ? (
        <AgentTypesSkeleton />
      ) : (
        <div className='flex flex-col gap-3'>
          {builtInTypes.map((type) => (
            <BuiltInTypeCard
              key={type.id}
              scope={scope}
              type={type}
              overridden={overriddenDefault(type)}
              modelDefault={modelDefault(type)}
              onSelectType={props.onSelectType}
            />
          ))}

          {customTypes.map((type) => (
            <CustomTypeCard
              key={type.id}
              scope={scope}
              type={type}
              modelLabel={
                models.find((candidate) => candidate.id === type.defaultModelId)?.label ??
                type.defaultModelId
              }
              busy={pendingId === type.id}
              inherited={inherited(type)}
              overrides={overrides(type)}
              overridden={overriddenDefault(type)}
              modelDefault={modelDefault(type)}
              onSelectType={props.onSelectType}
              onEdit={() => openEdit(type)}
              onToggleArchive={() => void toggleArchive(type)}
              onReset={() => void remove(type)}
              onDelete={() => setDeleteTarget(type)}
            />
          ))}

          {customTypes.length === 0 ? (
            <EmptyState
              title='No custom agent types yet'
              body='Create a type with its own prompt, default model, and effort, then start a conversation from it in the sidebar.'
              action={
                <Button type='button' size='sm' onClick={openNew} disabled={!canCreate}>
                  <PlusIcon aria-hidden='true' data-icon='inline-start' />
                  New type
                </Button>
              }
            />
          ) : null}
        </div>
      )}

      <AgentTypeEditor
        open={editorOpen}
        onOpenChange={setEditorOpen}
        type={editing}
        models={models}
        onSaved={typesResource.refresh}
      />

      <DeleteTypeDialog
        global={global}
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={(type) => void remove(type)}
      />
    </div>
  )
}
