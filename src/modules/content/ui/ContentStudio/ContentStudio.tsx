import { useEffect, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import useSWRSubscription from 'swr/subscription'
import { Button } from '../../../../components/ui/button'
import { Tabs, TabsContent } from '../../../../components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { useDockPanelVisibility } from '../../../../components/DockableWorkspace/DockableWorkspace'
import {
  PROJECT_FILE_CHANGES_KEY,
  subscribeProjectFileChanges,
} from '../../../../lib/workspaceProjectFile/workspaceProjectFile'
import {
  contentApi,
  mutateEntry,
  type ContentReference,
  type StudioList,
} from './studioApi'
import { StudioError, StudioText } from './StudioControls'
import { ContentEditor, retainedContentReferences } from './ContentEditor'
import { ContentOpportunities } from './ContentOpportunities'
import { ContentGeneration, type GenerationTarget } from './ContentGeneration'
import { StudioSectionBar } from './StudioSectionBar/StudioSectionBar'
import { PostsHome } from './PostsHome/PostsHome'
import { StudioSettings } from './StudioSettings/StudioSettings'
import { PostAgentButton } from './PostAgentButton/PostAgentButton'
import { startPostConversation } from './utils/startPostConversation/startPostConversation'
import {
  subscribeOpenStudioPost,
  takePendingStudioPost,
} from './utils/openStudioPost/openStudioPost'

type StudioPage = 'posts' | 'opportunities' | 'settings'

const studioCacheKeys = [
  'studio-list',
  'studio-entry',
  'studio-evidence',
  'studio-knowledge',
]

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
  const [creating, setCreating] = useState<{ featureId?: string; contextId?: string }>()
  const [title, setTitle] = useState('')
  const [type, setType] = useState('')
  const [createError, setCreateError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const catalog = useSWR<StudioList>(
    visible ? ['studio-projects'] : null,
    () => contentApi({ body: { operation: 'projects', all: false } }),
    { revalidateOnFocus: false },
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
  }, [change, mutate, visible])
  const projects = catalog.data?.projects ?? []
  const currentProjectId = catalog.data?.currentProjectId
  const projectName = (id: string) =>
    projects.find((item) => item.projectId === id)?.name ?? id
  const openPost = (reference: ContentReference) => {
    setEditor({ projectId: reference.projectId, id: reference.id })
    setPage('posts')
  }
  useEffect(() => {
    const { post } = takePendingStudioPost()
    if (post) {
      setEditor({ projectId: post.projectId, id: post.id })
      setPage('posts')
    }
    return subscribeOpenStudioPost({
      onOpen: (reference) => {
        setEditor({ projectId: reference.projectId, id: reference.id })
        setPage('posts')
      },
    }).unsubscribe
  }, [])
  const openCreate = () => {
    setTitle('')
    setType('article')
    setCreateError(undefined)
    setCreating({})
  }
  const create = async () => {
    if (busy || !currentProjectId || !title.trim() || !creating) return
    setBusy(true)
    setCreateError(undefined)
    try {
      const result = await mutateEntry({
        projectId: currentProjectId,
        mutation: {
          action: 'create',
          category: 'posts',
          featureId: creating.featureId,
          fields: {
            title,
            type,
            ...(creating.contextId ? { contexts: [creating.contextId] } : {}),
          },
        },
      })
      if (result.entry) {
        const reference = { projectId: currentProjectId, id: result.entry.metadata.id }
        openPost(reference)
        // Every new post gets its Content Agent conversation in the agents rail.
        await startPostConversation(reference).catch(() => undefined)
        void mutate((key) => Array.isArray(key) && key[0] === 'post-conversation')
      }
      setCreating(undefined)
      void mutate((key) => Array.isArray(key) && key[0] === 'studio-list')
    } catch (error) {
      setCreateError(error)
    } finally {
      setBusy(false)
    }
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
  const showSectionBar = !(page === 'posts' && editor)
  return (
    <div className='@container flex h-full min-h-0 flex-col text-sm'>
      {page === 'settings' ? (
        <StudioSettings
          active={visible}
          projectId={currentProjectId}
          projects={projects}
          onBack={() => setPage('posts')}
          onGenerate={setGeneration}
        />
      ) : (
        <Tabs
          value={page}
          onValueChange={(value) =>
            setPage(value === 'opportunities' ? 'opportunities' : 'posts')
          }
          className='min-h-0 flex-1 gap-0'
        >
          {showSectionBar && <StudioSectionBar />}
          {catalog.error && (
            <div className='p-3'>
              <StudioError error={catalog.error} />
            </div>
          )}
          <TabsContent
            value='posts'
            forceMount
            hidden={page !== 'posts'}
            className='min-h-0 data-[state=inactive]:hidden'
          >
            {editor ? (
              <div className='flex h-full min-h-0'>
                <div className='min-w-0 flex-1'>
                  <ContentEditor
                    key={editor.projectId + editor.id}
                    reference={editor}
                    active={postsVisible}
                    projectName={projectName(editor.projectId)}
                    onGenerate={() =>
                      setGeneration({
                        projectId: editor.projectId,
                        sources: { contentId: editor.id },
                        category: 'posts',
                      })
                    }
                    onBack={() => setEditor(undefined)}
                    onOpenFile={
                      editor.projectId === currentProjectId ? onOpenFile : undefined
                    }
                    onOpenSettings={() => setPage('settings')}
                    actions={
                      editor.projectId === currentProjectId ? (
                        <PostAgentButton reference={editor} active={postsVisible} />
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
                </div>
              </div>
            ) : (
              <PostsHome
                active={postsVisible}
                projectId={currentProjectId}
                onOpen={openPost}
                onCreate={openCreate}
                onOpenSettings={() => setPage('settings')}
                onGenerate={setGeneration}
                onOpenGenerated={openGenerated}
                onOpenFile={onOpenFile}
              />
            )}
          </TabsContent>
          <TabsContent value='opportunities' className='min-h-0 overflow-auto'>
            <ContentOpportunities
              key={props.workspaceId}
              active={visible && page === 'opportunities'}
              projectId={currentProjectId}
              onGenerate={setGeneration}
              onOpen={openGenerated}
              onOpenFile={onOpenFile}
            />
          </TabsContent>
        </Tabs>
      )}
      {generation && (
        <ContentGeneration
          target={generation}
          onClose={() => {
            setGeneration(undefined)
            void mutate((key) => Array.isArray(key) && key[0] === 'generation-pending')
          }}
          onSaved={openGenerated}
        />
      )}
      <Dialog
        open={Boolean(creating)}
        onOpenChange={(open) => {
          if (!busy && !open) setCreating(undefined)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create post</DialogTitle>
            <DialogDescription>
              {creating?.featureId
                ? 'Owner · ' + creating.featureId
                : 'Project-owned post'}
            </DialogDescription>
          </DialogHeader>
          <form
            className='flex flex-col gap-3'
            onSubmit={(event) => {
              event.preventDefault()
              void create()
            }}
          >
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
                disabled={!title.trim() || !type.trim() || !currentProjectId || busy}
              >
                Create post
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
