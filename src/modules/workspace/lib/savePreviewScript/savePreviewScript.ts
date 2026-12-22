import { apiPost } from '../../../../utils/api/api/api'
import { dispatchWorkspaceProjectFileChanged } from '../workspaceProjectFile/workspaceProjectFile'

export async function savePreviewScript(props: { script: string }): Promise<void> {
  const saved = await apiPost<{ ok: true; file: string }>({
    path: '/api/project/config?workspace=main',
    body: { preview: { npmScript: props.script } },
  })
  dispatchWorkspaceProjectFileChanged(saved.file)
}
