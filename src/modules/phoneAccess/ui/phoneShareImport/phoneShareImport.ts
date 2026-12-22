import { useEffect, useState } from 'react'
import { attachmentsFit } from '@agent-center/modules/conversations/core/chatAttachments/chatAttachments'

const cacheName = 'agent-center-phone-shares-v1'
export type PhoneSharedContent = { id: string; text: string; files: File[] }

export function usePhoneShareImport(props: { enabled: boolean }) {
  const [content, setContent] = useState<PhoneSharedContent | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    if (!props.enabled) return
    const params = new URLSearchParams(window.location.search)
    const shareError = params.get('shareError')
    const id = params.get('share')
    if (shareError) {
      setError(
        shareError === 'too-large'
          ? 'Shared content exceeds the chat attachment or message limit.'
          : 'The shared content could not be received.',
      )
      return
    }
    if (!id || !/^[a-f0-9-]{36}$/.test(id)) return
    let active = true
    setLoading(true)
    void (async () => {
      const cache = await caches.open(cacheName)
      const response = await cache.match(`/shared/${id}`)
      if (!response) throw new Error('Shared content is no longer available.')
      const data = await response.formData()
      const text = ['title', 'text', 'url']
        .map((key) => String(data.get(key) || '').trim())
        .filter(Boolean)
        .join('\n\n')
      const files = data
        .getAll('files')
        .filter((entry): entry is File => entry instanceof File && entry.size > 0)
      if (!attachmentsFit({ files }) || text.length > 12000)
        throw new Error('Shared content exceeds the chat attachment or message limit.')
      if (active) setContent({ id, text, files })
    })()
      .catch((reason) => {
        if (active)
          setError(
            reason instanceof Error ? reason.message : 'Unable to read shared content.',
          )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [props.enabled])

  const dismiss = async (): Promise<void> => {
    const target = new URL(window.location.href)
    const id = target.searchParams.get('share')
    if (id && /^[a-f0-9-]{36}$/.test(id))
      await (await caches.open(cacheName)).delete(`/shared/${id}`)
    target.searchParams.delete('share')
    target.searchParams.delete('shareError')
    window.history.replaceState(null, '', target.href)
    setContent(null)
    setError(null)
  }
  return { content, loading, error, dismiss }
}
