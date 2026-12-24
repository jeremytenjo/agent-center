import { useEffect, useRef, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import useSWRSubscription from 'swr/subscription'
import { useDockPanelVisibility } from '../../../workspace/ui/DockableWorkspace/DockableWorkspacePanelContent/DockableWorkspacePanelContent'
import {
  PROJECT_FILE_CHANGES_KEY,
  subscribeProjectFileChanges,
} from '../../../workspace/lib/workspaceProjectFile/workspaceProjectFile'
import { contentApi, type ContentReference, type StudioList } from './studioApi'
import { StudioError } from './StudioControls'
import { ContentEditor } from './ContentEditor'
import { retainedContentReferences } from './utils/retainedContentDrafts/retainedContentDrafts'
import { ContentOpportunities } from './ContentOpportunities'
import { ContentGeneration, type GenerationTarget } from './ContentGeneration'
import { PostsHome } from './PostsHome/PostsHome'
import { StudioSettings } from './StudioSettings/StudioSettings'
import { PostAgentButton } from './PostAgentButton/PostAgentButton'
import { startPostConversation } from './utils/startPostConversation/startPostConversation'
import {
  subscribeOpenStudioPost,
  takePendingStudioPost,
} from './utils/openStudioPost/openStudioPost'
import { SectionErrorBoundary } from '../../../../components/ui/SectionErrorBoundary/SectionErrorBoundary'
import { CreatePostDialog } from './CreatePostDialog/CreatePostDialog'

type StudioPage = 'posts' | 'opportunities' | 'settings'

const studioCacheKeys = [
  'studio-list',
  'studio-entry',
  'studio-evidence',
  'studio-knowledge',
]

/**
 * Refreshes Content Studio's cached data shortly after a post, context file or
 * the project config changes on disk.
 */
function useStudioFileRefresh(props: { visible: boolean }) {
  const { mutate } = useSWRConfig()
  const changes = useSWRSubscription(
    props.visible ? PROJECT_FILE_CHANGES_KEY : null,
    subscribeProjectFileChanges,
  )
  const change = changes.data
  useEffect(() => {
    if (
      !props.visible ||
      !change?.paths.some((path) =>
        /(?:^|\/)content\/(?:posts|context)(?:\/|$)|(?:^|\/)agent-center\.config\.ts$/.test(
          path,
        ),
      )
    )
      return
    const timer = window.setTimeout(
      () => void mutate((key) => Array.isArray(key) && studioCacheKeys.includes(key[0])),
      200,
    )
    return () => window.clearTimeout(timer)
  }, [change, mutate, props.visible])
}

/** Opens a post another surface asked for, such as the command bar. */
function useOpenPostRequests(props: { onOpen: (reference: ContentReference) => void }) {
  const onOpen = useRef(props.onOpen)
  onOpen.current = props.onOpen
  useEffect(() => {
    const { post } = takePendingStudioPost()
    if (post) onOpen.current(post)
    return subscribeOpenStudioPost({ onOpen: (reference) => onOpen.current(reference) })
      .unsubscribe
  }, [])
}

/** One open post. Only the current project's posts get file links and the Content Agent. */
function OpenPost(props: {
  reference: ContentReference
  active: boolean
  projectName: string
  current: boolean
  onBack: () => void
  onOpenFile?: (path: string) => void
  onOpenSettings: () => void
}) {
  const editor = props.reference
  const { mutate } = useSWRConfig()
  return (
    <div className='flex h-full min-h-0'>
      <div className='min-w-0 flex-1'>
        <SectionErrorBoundary label='Post editor' resetKey={editor.projectId + editor.id}>
          <ContentEditor
            key={editor.projectId + editor.id}
            reference={editor}
            active={props.active}
            projectName={props.projectName}
            onBack={props.onBack}
            onOpenFile={props.current ? props.onOpenFile : undefined}
            onOpenSettings={props.onOpenSettings}
            actions={
              props.current ? (
                <PostAgentButton reference={editor} active={props.active} />
              ) : undefined
            }
            onChanged={() => {
              void mutate(
                (key) =>
                  Array.isArray(key) &&
                  ['studio-list', 'studio-evidence'].includes(key[0]),
              )
            }}
          />
        </SectionErrorBoundary>
      </div>
    </div>
  )
}

/**
 * The project's Content Studio: the posts homepage, opportunities, Content
 * Studio Settings, and one open post with its Content Agent chat.
 */
export function ContentStudio(props: {
  workspaceId?: string
  onOpenFile?: (path: string) => void
}) {
  const onOpenFile = props.onOpenFile
  const visible = useDockPanelVisibility()
  const { mutate } = useSWRConfig()
  const [page, setPage] = useState<StudioPage>('posts')
  const [generation, setGeneration] = useState<GenerationTarget>()
  const [editor, setEditor] = useState<ContentReference | undefined>(
    () => takePendingStudioPost().post ?? retainedContentReferences().posts,
  )
  const [creating, setCreating] = useState<{
    featureId?: string
    contextId?: string
  }>()
  // Remounts the create dialog so each opening starts with an empty form.
  const [createKey, setCreateKey] = useState(0)
  const catalog = useSWR<StudioList>(
    visible ? ['studio-projects'] : null,
    () => contentApi({ body: { operation: 'projects', all: false } }),
    { revalidateOnFocus: false },
  )
  useStudioFileRefresh({ visible })
  const projects = catalog.data?.projects ?? []
  const currentProjectId = catalog.data?.currentProjectId
  const projectName = (id: string) =>
    projects.find((item) => item.projectId === id)?.name ?? id
  const openPost = (reference: ContentReference) => {
    setEditor({ projectId: reference.projectId, id: reference.id })
    setPage('posts')
  }
  useOpenPostRequests({ onOpen: openPost })
  const openCreate = () => {
    setCreateKey((value) => value + 1)
    setCreating({})
  }
  const openGenerated = (result: { projectId: string; id: string }) => {
    openPost(result)
    setGeneration(undefined)
    void mutate(
      (key) =>
        Array.isArray(key) &&
        [
          'studio-list',
          'studio-entry',
          'content-opportunities',
          'generation-pending',
          'generation-recovery-list',
          'opportunity-related',
        ].includes(key[0]),
    )
  }
  const postsVisible = visible && page === 'posts'
  return (
    <div className='@container flex h-full min-h-0 flex-col text-sm'>
      {page === 'settings' ? (
        <SectionErrorBoundary label='Content Studio settings'>
          <StudioSettings
            active={visible}
            projectId={currentProjectId}
            projects={projects}
            onBack={() => setPage('posts')}
            onGenerate={setGeneration}
          />
        </SectionErrorBoundary>
      ) : page === 'opportunities' ? (
        <div className='min-h-0 flex-1 overflow-auto'>
          <SectionErrorBoundary label='Opportunities'>
            <ContentOpportunities
              key={props.workspaceId}
              active={visible}
              projectId={currentProjectId}
              onGenerate={setGeneration}
              onOpen={openGenerated}
              onOpenFile={onOpenFile}
              onBack={() => setPage('posts')}
            />
          </SectionErrorBoundary>
        </div>
      ) : (
        <>
          {catalog.error && (
            <div className='p-3'>
              <StudioError error={catalog.error} />
            </div>
          )}
          <div className='min-h-0 flex-1'>
            {editor ? (
              <OpenPost
                reference={editor}
                active={postsVisible}
                projectName={projectName(editor.projectId)}
                current={editor.projectId === currentProjectId}
                onBack={() => setEditor(undefined)}
                onOpenFile={onOpenFile}
                onOpenSettings={() => setPage('settings')}
              />
            ) : (
              <SectionErrorBoundary label='Posts'>
                <PostsHome
                  active={postsVisible}
                  projectId={currentProjectId}
                  onOpen={openPost}
                  onCreate={openCreate}
                  onOpenSettings={() => setPage('settings')}
                  onOpenOpportunities={() => setPage('opportunities')}
                  onGenerate={setGeneration}
                  onOpenGenerated={openGenerated}
                  onOpenFile={onOpenFile}
                />
              </SectionErrorBoundary>
            )}
          </div>
        </>
      )}
      {generation && (
        <SectionErrorBoundary label='Content generation'>
          <ContentGeneration
            target={generation}
            onClose={() => {
              setGeneration(undefined)
              void mutate((key) => Array.isArray(key) && key[0] === 'generation-pending')
            }}
            onSaved={openGenerated}
          />
        </SectionErrorBoundary>
      )}
      <CreatePostDialog
        key={createKey}
        creating={creating}
        projectId={currentProjectId}
        onClose={() => setCreating(undefined)}
        onCreated={async (reference) => {
          openPost(reference)
          // Every new post gets its Content Agent conversation in the agents rail.
          await startPostConversation(reference).catch(() => undefined)
          void mutate((key) => Array.isArray(key) && key[0] === 'post-conversation')
        }}
        onListChanged={() =>
          void mutate((key) => Array.isArray(key) && key[0] === 'studio-list')
        }
      />
    </div>
  )
}
