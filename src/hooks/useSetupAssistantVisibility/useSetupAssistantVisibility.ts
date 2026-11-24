import useSWR from 'swr'
import type { SetupAssistantSettings } from '../../schemas/setupAssistantSettings.schema'
import { apiGet, apiPost } from '../../utils/api'

export function useSetupAssistantVisibility(): {
  visible: boolean
  loading: boolean
  error: string | null
  setVisible: (visible: boolean) => Promise<void>
} {
  const settings = useSWR<SetupAssistantSettings>(
    '/api/project/setup-assistant',
    (path: string) => apiGet({ path }),
    { shouldRetryOnError: false },
  )
  return {
    visible: settings.data?.visible ?? true,
    loading: !settings.data && !settings.error,
    error: settings.error instanceof Error ? settings.error.message : null,
    setVisible: async (visible) => {
      const result = await apiPost<SetupAssistantSettings>({
        path: '/api/project/setup-assistant',
        body: { visible },
      })
      await settings.mutate(result, { revalidate: false })
    },
  }
}
