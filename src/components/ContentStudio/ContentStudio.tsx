import { useEffect, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import useSWRSubscription from 'swr/subscription'
import { FileTextIcon, ListFilterIcon, PlusIcon, RefreshCwIcon } from 'lucide-react'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { FieldGroup } from '../ui/field'
import { Skeleton } from '../ui/skeleton'
import { EmptyState } from '../ui/Ui'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { useDockPanelVisibility } from '../DockableWorkspace/DockableWorkspace'
import {
  PROJECT_FILE_CHANGES_KEY,
  subscribeProjectFileChanges,
} from '../../lib/workspaceProjectFile/workspaceProjectFile'
import { editorialStatusSchema } from '../../schemas/content.schema'
import {
  contentApi,
  mutateEntry,
  type ContentReference,
  type StudioList,
} from './studioApi'
import { StudioError, StudioSelect, StudioText } from './StudioControls'
import { ContentEditor, retainedContentReferences } from './ContentEditor'
import { DevelopmentContext } from './DevelopmentContext'
import { WritingStudio } from './WritingStudio'
import { ContentOpportunities } from './ContentOpportunities'
import { ContentGeneration, type GenerationTarget } from './ContentGeneration'
import { ContentConversations } from './ContentConversations'

type EditorialView = 'posts' | 'changelog'
type StudioScope = 'project' | 'feature' | 'conversation' | 'global'
const views = [
  { id: 'opportunities', label: 'Opportunities' },
  { id: 'conversations', label: 'Conversations' },
  { id: 'posts', label: 'Posts' },
  { id: 'changelog', label: 'Changelog' },
  { id: 'knowledge', label: 'Development Context' },
  { id: 'profiles', label: 'Writing Profiles' },
  { id: 'strategies', label: 'Content Strategies' },
]
const initialFilters = {
  search: '',
  type: '',
  tag: '',
  context: '',
  featureId: '',
  status: 'all',
  sort: 'updated',
}

export function ContentStudio(props: {
  featureId?: string
  conversationId?: string
  workspaceId: string
  initialGlobal?: boolean
  onOpenFile: (path: string) => void
}) {
  const visible = useDockPanelVisibility()
  const { mutate } = useSWRConfig()
  const [view, setView] = useState('posts')
  const [generation, setGeneration] = useState<GenerationTarget>()
  const [scopeOverride, setScopeOverride] = useState<{
    workspace: string
    value: StudioScope
  }>()
  const workspace = JSON.stringify([
    props.workspaceId,
    props.featureId,
    props.conversationId,
    props.initialGlobal,
  ])
  const defaultScope = props.initialGlobal
    ? 'global'
    : props.conversationId
      ? 'conversation'
      : props.featureId
        ? 'feature'
        : 'project'
  const scope =
    scopeOverride?.workspace === workspace ? scopeOverride.value : defaultScope
  const [projectFilter, setProjectFilter] = useState('all')
  const [filters, setFilters] = useState(initialFilters)
  const [searchFilters, setSearchFilters] = useState(initialFilters)
  const [offset, setOffset] = useState(0)
  const [editors, setEditors] = useState<
    Partial<Record<EditorialView, ContentReference>>
  >(() => retainedContentReferences())
  const [createTarget, setCreateTarget] = useState<{
    category: EditorialView
    featureId?: string
    conversationId?: string
    contextId?: string
    global: boolean
  }>()
  const [title, setTitle] = useState('')
  const [type, setType] = useState('')
  const [target, setTarget] = useState('')
  const [createError, setCreateError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const isEditorial = view === 'posts' || view === 'changelog'
  const projectId =
    scope === 'global' && projectFilter !== 'all' ? projectFilter : undefined
  const featureId = scope === 'feature' ? props.featureId : undefined
  const conversationId = scope === 'conversation' ? props.conversationId : undefined
  const global = scope === 'global'

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchFilters(filters)
      setOffset(0)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [filters])
  useEffect(() => {
    setOffset(0)
  }, [view, scope, projectId, featureId, conversationId])
  const catalog = useSWR<StudioList>(
    visible ? ['studio-projects', global] : null,
    () =>
      contentApi({
        body: { operation: 'projects', all: global },
      }),
    { revalidateOnFocus: false },
  )
  const list = useSWR<StudioList>(
    visible && isEditorial
      ? [
          'studio-list',
          global,
          projectId,
          featureId,
          conversationId,
          view,
          searchFilters,
          offset,
        ]
      : null,
    () =>
      contentApi({
        body: {
          operation: 'list',
          all: global,
          projectId,
          filters: {
            category: view,
            associatedFeatureId:
              featureId ?? (searchFilters.featureId.trim() || undefined),
            conversationId,
            search: searchFilters.search.trim() || undefined,
            tag: searchFilters.tag.trim() || undefined,
            type: searchFilters.type.trim() || undefined,
            context: searchFilters.context.trim() || undefined,
            status: searchFilters.status === 'all' ? undefined : searchFilters.status,
            sort: searchFilters.sort,
            offset,
            limit: 30,
          },
        },
      }),
    {
      revalidateOnFocus: global,
      refreshInterval: global && (!isEditorial || !editors[view]) ? 20_000 : 0,
      keepPreviousData: false,
    },
  )
  const changes = useSWRSubscription(
    visible ? PROJECT_FILE_CHANGES_KEY : null,
    subscribeProjectFileChanges,
  )
  const change = changes.data
  useEffect(() => {
    if (
      !visible ||
      !change?.paths.some((path) =>
        /(?:^|\/)content\/(?:posts|changelog|context)(?:\/|$)|(?:^|\/)agent-center\.config\.ts$/.test(
          path,
        ),
      )
    )
      return
    const timer = window.setTimeout(
      () =>
        void mutate(
          (key) =>
            Array.isArray(key) &&
            [
              'studio-list',
              'studio-entry',
              'studio-evidence',
              'studio-knowledge',
            ].includes(key[0]),
        ),
      200,
    )
    return () => window.clearTimeout(timer)
  }, [change, mutate, visible])
  const projects = catalog.data?.projects ?? []
  const currentProjectId = catalog.data?.currentProjectId
  const selectScope = (value: string) =>
    setScopeOverride({ workspace, value: value as StudioScope })
  const targetOptions = projects.map((item) => ({
    value: item.projectId,
    label: item.name,
  }))
  const openCreate = () => {
    if (!isEditorial) return
    setTitle('')
    setType(view === 'changelog' ? 'release-note' : 'article')
    setCreateError(undefined)
    setTarget(projectId ?? (global ? '' : (currentProjectId ?? '')))
    setCreateTarget({ category: view, featureId, conversationId, global })
  }
  const create = async () => {
    if (busy || !target || !title.trim() || !createTarget) return
    setBusy(true)
    setCreateError(undefined)
    try {
      const result = await mutateEntry({
        projectId: target,
        mutation: {
          action: 'create',
          category: createTarget.category,
          featureId: createTarget.featureId,
          fields: {
            title,
            type,
            ...(createTarget.contextId ? { contexts: [createTarget.contextId] } : {}),
            ...(createTarget.conversationId
              ? { conversations: [{ id: createTarget.conversationId }] }
              : {}),
          },
        },
      })
      if (result.entry) {
        const id = result.entry.metadata.id
        setEditors((previous) => ({
          ...previous,
          [createTarget.category]: { projectId: target, id },
        }))
      }
      setView(createTarget.category)
      setCreateTarget(undefined)
      void list.mutate()
    } catch (error) {
      setCreateError(error)
    } finally {
      setBusy(false)
    }
  }
  const openGenerated = (result: {
    projectId: string
    id: string
    category: EditorialView
  }) => {
    setEditors((previous) => ({
      ...previous,
      [result.category]: { projectId: result.projectId, id: result.id },
    }))
    setView(result.category)
    setGeneration(undefined)
    void mutate(
      (key) =>
        Array.isArray(key) &&
        [
          'studio-list',
          'studio-entry',
          'content-opportunities',
          'generation-pending',
          'opportunity-related',
        ].includes(key[0]),
    )
  }
  const advancedFilters = [
    filters.type,
    filters.tag,
    filters.context,
    !featureId && filters.featureId,
  ].filter(Boolean).length
  const hasListFilters = Boolean(
    advancedFilters || filters.search || filters.status !== 'all',
  )
  const currentName = (id: string) =>
    projects.find((item) => item.projectId === id)?.name ?? id
  return (
    <div className='@container flex h-full min-h-0 flex-col text-sm'>
      <Tabs value={view} onValueChange={setView} className='min-h-0 flex-1 gap-0'>
        <header className='flex shrink-0 flex-col gap-2 border-b bg-card px-4 py-2 @5xl:flex-row @5xl:items-center @5xl:justify-between @5xl:px-6'>
          <div className='min-w-0 overflow-x-auto'>
            <TabsList variant='line' className='gap-3' aria-label='Content Studio views'>
              {views.map((item) => (
                <TabsTrigger key={item.id} value={item.id}>
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <div className='flex shrink-0 flex-wrap items-center gap-2'>
            <div className='w-36'>
              <StudioSelect
                label='Scope'
                hideLabel
                value={scope}
                onChange={selectScope}
                options={[
                  { value: 'project', label: 'Current project' },
                  ...(props.featureId
                    ? [{ value: 'feature', label: 'Current feature' }]
                    : []),
                  ...(props.conversationId
                    ? [{ value: 'conversation', label: 'Conversation' }]
                    : []),
                  { value: 'global', label: 'All projects' },
                ]}
              />
            </div>
            {global && (
              <div className='w-40'>
                <StudioSelect
                  label='Project'
                  hideLabel
                  value={projectFilter}
                  onChange={setProjectFilter}
                  options={[{ value: 'all', label: 'All projects' }, ...targetOptions]}
                />
              </div>
            )}
          </div>
        </header>
        {catalog.error && (
          <div className='p-3'>
            <StudioError error={catalog.error} />
          </div>
        )}
        {(['posts', 'changelog'] as const).map((category) => {
          const editor = editors[category]
          return (
            <TabsContent
              key={category}
              value={category}
              forceMount
              hidden={view !== category}
              className='min-h-0 data-[state=inactive]:hidden'
            >
              {editor ? (
                <ContentEditor
                  key={editor.projectId + editor.id}
                  reference={editor}
                  active={visible && view === category}
                  projectName={currentName(editor.projectId)}
                  onGenerate={() =>
                    setGeneration({
                      projectId: editor.projectId,
                      sources: { contentId: editor.id },
                      category,
                    })
                  }
                  onBack={() =>
                    setEditors((previous) => ({ ...previous, [category]: undefined }))
                  }
                  onOpenFile={
                    editor.projectId === currentProjectId ? props.onOpenFile : undefined
                  }
                  onChanged={() => {
                    void mutate(
                      (key) =>
                        Array.isArray(key) &&
                        ['studio-list', 'studio-evidence'].includes(key[0]),
                    )
                  }}
                />
              ) : view === category ? (
                <div className='h-full overflow-auto'>
                  <div className='mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 @xl:p-6'>
                    <div className='flex flex-wrap items-center justify-between gap-2'>
                      <h2 className='flex items-center gap-2 text-2xl font-semibold tracking-tight'>
                        {category === 'posts' ? 'Posts' : 'Changelog'}
                        {featureId && <Badge variant='outline'>{featureId}</Badge>}
                      </h2>
                      <div className='flex gap-2'>
                        <Button
                          size='icon-sm'
                          variant='outline'
                          onClick={() => {
                            void catalog.mutate()
                            void list.mutate()
                          }}
                          aria-label='Refresh content'
                        >
                          <RefreshCwIcon />
                        </Button>
                        <Button
                          size='sm'
                          onClick={openCreate}
                          disabled={!currentProjectId}
                        >
                          <PlusIcon />
                          {category === 'posts' ? 'New post' : 'New changelog entry'}
                        </Button>
                      </div>
                    </div>
                    <Collapsible className='flex flex-col gap-3'>
                      <div className='flex flex-wrap items-end gap-2'>
                        <div className='w-full @lg:w-64'>
                          <StudioText
                            label='Search'
                            placeholder={
                              category === 'posts' ? 'Search posts' : 'Search changelog'
                            }
                            value={filters.search}
                            onChange={(search) =>
                              setFilters((previous) => ({ ...previous, search }))
                            }
                            hideLabel
                          />
                        </div>
                        <div className='w-36'>
                          <StudioSelect
                            label='Status'
                            hideLabel
                            value={filters.status}
                            onChange={(status) =>
                              setFilters((previous) => ({ ...previous, status }))
                            }
                            options={[
                              { value: 'all', label: 'All statuses' },
                              ...editorialStatusSchema.options.map((value) => ({
                                value,
                                label: value[0].toUpperCase() + value.slice(1),
                              })),
                            ]}
                          />
                        </div>
                        <div className='w-36'>
                          <StudioSelect
                            label='Sort'
                            hideLabel
                            value={filters.sort}
                            onChange={(sort) =>
                              setFilters((previous) => ({ ...previous, sort }))
                            }
                            options={[
                              { value: 'updated', label: 'Last updated' },
                              { value: 'created', label: 'Date created' },
                            ]}
                          />
                        </div>
                        <CollapsibleTrigger asChild>
                          <Button variant='outline' size='sm'>
                            <ListFilterIcon data-icon='inline-start' />
                            Filters
                            {advancedFilters > 0 && (
                              <Badge variant='secondary'>{advancedFilters}</Badge>
                            )}
                          </Button>
                        </CollapsibleTrigger>
                        {hasListFilters && (
                          <Button
                            variant='ghost'
                            size='sm'
                            onClick={() =>
                              setFilters((previous) => ({
                                ...initialFilters,
                                sort: previous.sort,
                              }))
                            }
                          >
                            Clear filters
                          </Button>
                        )}
                      </div>
                      <CollapsibleContent>
                        <FieldGroup className='grid max-w-3xl grid-cols-2 gap-3 rounded-xl border bg-card p-3 @xl:grid-cols-4'>
                          {(
                            [
                              { key: 'type', label: 'Type' },
                              { key: 'tag', label: 'Tag' },
                              { key: 'context', label: 'Context ID' },
                              ...(!featureId
                                ? ([{ key: 'featureId', label: 'Feature ID' }] as const)
                                : []),
                            ] as const
                          ).map((item) => (
                            <StudioText
                              key={item.key}
                              label={item.label}
                              value={filters[item.key]}
                              onChange={(value) =>
                                setFilters((previous) => ({
                                  ...previous,
                                  [item.key]: value,
                                }))
                              }
                            />
                          ))}
                        </FieldGroup>
                      </CollapsibleContent>
                    </Collapsible>
                    <StudioError
                      error={
                        String(list.error) === String(catalog.error)
                          ? undefined
                          : list.error
                      }
                    />
                    {list.isLoading && (
                      <Skeleton className='h-32' aria-label='Loading content' />
                    )}
                    {list.data?.entries.length ? (
                      <div className='overflow-hidden rounded-xl border bg-card'>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              {[
                                'Title',
                                ...(global ? ['Project'] : []),
                                'Feature',
                                'Type',
                                'Status',
                                'Updated',
                                'Media',
                                'Sources',
                              ].map((label) => (
                                <TableHead key={label}>{label}</TableHead>
                              ))}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {list.data.entries.map((row) => {
                              const id = row.id
                              return (
                                <TableRow key={row.projectId + row.path}>
                                  <TableCell className='whitespace-normal'>
                                    {id ? (
                                      <Button
                                        size='sm'
                                        variant='link'
                                        className='h-auto p-0 text-left whitespace-normal'
                                        onClick={() =>
                                          setEditors((previous) => ({
                                            ...previous,
                                            [category]: { projectId: row.projectId, id },
                                          }))
                                        }
                                      >
                                        {row.title}
                                      </Button>
                                    ) : (
                                      row.path
                                    )}
                                    {row.diagnostics
                                      .filter((item) => item.severity === 'error')
                                      .map((item) => (
                                        <div
                                          key={item.path + item.message}
                                          className='text-xs text-muted-foreground'
                                        >
                                          {item.message}
                                        </div>
                                      ))}
                                    {!id && row.projectId === currentProjectId && (
                                      <Button
                                        size='sm'
                                        variant='link'
                                        onClick={() =>
                                          props.onOpenFile(row.path + '/index.md')
                                        }
                                      >
                                        Open Markdown file
                                      </Button>
                                    )}
                                  </TableCell>
                                  {global && (
                                    <TableCell>{currentName(row.projectId)}</TableCell>
                                  )}
                                  <TableCell>{row.featureId ?? 'Project'}</TableCell>
                                  <TableCell>{row.type ?? '—'}</TableCell>
                                  <TableCell>
                                    {row.status && (
                                      <Badge variant='secondary'>{row.status}</Badge>
                                    )}
                                  </TableCell>
                                  <TableCell>
                                    {row.updatedAt
                                      ? new Date(row.updatedAt).toLocaleDateString()
                                      : '—'}
                                  </TableCell>
                                  <TableCell>{row.media.length || '—'}</TableCell>
                                  <TableCell>{row.hasContext ? 'Linked' : '—'}</TableCell>
                                </TableRow>
                              )
                            })}
                          </TableBody>
                        </Table>
                      </div>
                    ) : (
                      list.data && (
                        <EmptyState
                          title={
                            category === 'posts'
                              ? 'No posts found'
                              : 'No changelog entries found'
                          }
                          icon={<FileTextIcon />}
                          body={
                            hasListFilters
                              ? 'Adjust the filters to see more results.'
                              : undefined
                          }
                        />
                      )
                    )}
                    {(offset > 0 || list.data?.nextOffset !== undefined) && (
                      <div className='mt-3 flex gap-2'>
                        <Button
                          size='sm'
                          variant='outline'
                          disabled={!offset}
                          onClick={() => setOffset(Math.max(offset - 30, 0))}
                        >
                          Previous
                        </Button>
                        <Button
                          size='sm'
                          variant='outline'
                          disabled={list.data?.nextOffset === undefined}
                          onClick={() => setOffset(list.data?.nextOffset ?? 0)}
                        >
                          Next
                        </Button>
                      </div>
                    )}
                    {list.data?.diagnostics.map((item, index) => (
                      <div key={index} className='mt-2 text-xs text-muted-foreground'>
                        {item.path ? item.path + ' · ' : ''}
                        {item.message}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </TabsContent>
          )
        })}
        <TabsContent value='opportunities' className='min-h-0 overflow-auto'>
          <ContentOpportunities
            key={workspace + scope + (projectId ?? '')}
            active={visible && view === 'opportunities'}
            global={global}
            projectId={projectId}
            currentProjectId={currentProjectId}
            projects={projects}
            featureId={featureId}
            conversationId={conversationId}
            onGenerate={setGeneration}
            onOpen={openGenerated}
          />
        </TabsContent>
        <TabsContent value='conversations' className='min-h-0 overflow-auto'>
          <ContentConversations
            key={workspace + scope + (projectId ?? '')}
            active={visible && view === 'conversations'}
            projectId={projectId}
            currentProjectId={currentProjectId}
            projects={projects}
          />
        </TabsContent>
        <TabsContent
          value='knowledge'
          forceMount
          hidden={view !== 'knowledge'}
          className='min-h-0 overflow-auto data-[state=inactive]:hidden'
        >
          <DevelopmentContext
            active={visible && view === 'knowledge'}
            global={global}
            projectId={projectId}
            currentProjectId={currentProjectId}
            projects={projects}
            featureId={featureId}
            conversationId={conversationId}
            onGenerate={(context) =>
              setGeneration({
                projectId: context.projectId,
                sources: { contextIds: [context.id] },
              })
            }
            onDraftChangelog={
              editors.changelog
                ? undefined
                : (context) => {
                    setTitle(context.title)
                    setType('release-note')
                    setTarget(context.projectId)
                    setCreateError(undefined)
                    setCreateTarget({
                      category: 'changelog',
                      featureId: context.featureId ?? undefined,
                      contextId: context.id,
                      global: false,
                    })
                  }
            }
          />
        </TabsContent>
        {['profiles', 'strategies'].map((mode) => (
          <TabsContent
            key={mode}
            value={mode}
            forceMount
            hidden={view !== mode}
            className='min-h-0 overflow-auto data-[state=inactive]:hidden'
          >
            <WritingStudio
              mode={mode === 'profiles' ? 'profiles' : 'strategies'}
              active={visible && view === mode}
              projectId={projectId ?? currentProjectId}
              projects={projects}
            />
          </TabsContent>
        ))}
      </Tabs>
      {generation && (
        <ContentGeneration
          target={generation}
          onClose={() => {
            setGeneration(undefined)
            void mutate(
              (key) =>
                Array.isArray(key) &&
                ['generation-pending', 'content-generation-policy'].includes(key[0]),
            )
          }}
          onSaved={openGenerated}
        />
      )}
      <Dialog
        open={Boolean(createTarget)}
        onOpenChange={(open) => {
          if (!busy && !open) setCreateTarget(undefined)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {createTarget?.category === 'changelog'
                ? 'New changelog entry'
                : 'New post'}
            </DialogTitle>
            <DialogDescription>
              {createTarget?.featureId
                ? 'Owner · ' + createTarget.featureId
                : 'Project-owned content'}
            </DialogDescription>
          </DialogHeader>
          <form
            className='flex flex-col gap-3'
            onSubmit={(event) => {
              event.preventDefault()
              void create()
            }}
          >
            <StudioSelect
              label='Owning project'
              value={target || 'none'}
              onChange={setTarget}
              disabled={!createTarget?.global || busy}
              options={[{ value: 'none', label: 'Select a project' }, ...targetOptions]}
            />
            <StudioText label='Title' value={title} onChange={setTitle} disabled={busy} />
            <StudioText
              label='Content type'
              value={type}
              onChange={setType}
              disabled={busy}
              placeholder='article'
            />
            <StudioError error={createError} />
            <DialogFooter>
              <Button
                type='submit'
                disabled={
                  !title.trim() || !type.trim() || !target || target === 'none' || busy
                }
              >
                Create draft
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
