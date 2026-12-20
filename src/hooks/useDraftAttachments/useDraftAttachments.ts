import { useCallback, useEffect, useRef, useState } from 'react'
import type { SetStateAction } from 'react'

type StoredFile = { name: string; type: string; lastModified: number; blob: Blob }
type DraftState = {
  key: string | null
  files: File[]
  ready: boolean
  error: string | null
}
const databaseName = 'agent-center-draft-attachments'
const storeName = 'drafts'
const pendingWrites = new Map<string, Promise<void>>()

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Draft storage is blocked.'))
  })
}

async function readFiles(props: { key: string }): Promise<{ files: File[] }> {
  await pendingWrites.get(props.key)
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const request = db
        .transaction(storeName, 'readonly')
        .objectStore(storeName)
        .get(props.key)
      request.onsuccess = () =>
        resolve({
          files: ((request.result ?? []) as StoredFile[]).map(
            (file) =>
              new File([file.blob], file.name, {
                type: file.type,
                lastModified: file.lastModified,
              }),
          ),
        })
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

export function saveDraftAttachments(props: {
  key: string
  files: File[]
}): Promise<void> {
  const prior = pendingWrites.get(props.key) ?? Promise.resolve()
  const operation = prior
    .catch(() => undefined)
    .then(async () => {
      const db = await openDatabase()
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = db.transaction(storeName, 'readwrite')
          const store = transaction.objectStore(storeName)
          if (props.files.length)
            store.put(
              props.files.map((file) => ({
                name: file.name,
                type: file.type,
                lastModified: file.lastModified,
                blob: file,
              })),
              props.key,
            )
          else store.delete(props.key)
          transaction.oncomplete = () => resolve()
          transaction.onerror = () => reject(transaction.error)
          transaction.onabort = () => reject(transaction.error)
        })
      } finally {
        db.close()
      }
    })
  pendingWrites.set(props.key, operation)
  void operation
    .finally(() => {
      if (pendingWrites.get(props.key) === operation) pendingWrites.delete(props.key)
    })
    .catch(() => undefined)
  return operation
}

export function useDraftAttachments(props: { draftKey: string | null }): {
  attachments: File[]
  setAttachments: (value: SetStateAction<File[]>) => void
  ready: boolean
  error: string | null
} {
  const [state, setState] = useState<DraftState>({
    key: null,
    files: [],
    ready: false,
    error: null,
  })
  const current = useRef(state)
  useEffect(() => {
    let cancelled = false
    const initial: DraftState = {
      key: props.draftKey,
      files: [],
      ready: !props.draftKey,
      error: null,
    }
    current.current = initial
    setState(initial)
    if (props.draftKey)
      void readFiles({ key: props.draftKey })
        .then(({ files }) => {
          if (cancelled) return
          const next = { key: props.draftKey, files, ready: true, error: null }
          current.current = next
          setState(next)
        })
        .catch(() => {
          if (cancelled) return
          const next = {
            key: props.draftKey,
            files: [],
            ready: true,
            error: 'Draft attachments could not be restored or saved in this browser.',
          }
          current.current = next
          setState(next)
        })
    return () => {
      cancelled = true
    }
  }, [props.draftKey])
  const setAttachments = useCallback(
    (value: SetStateAction<File[]>): void => {
      if (
        !props.draftKey ||
        current.current.key !== props.draftKey ||
        !current.current.ready
      )
        return
      const files = typeof value === 'function' ? value(current.current.files) : value
      const next = { ...current.current, files }
      current.current = next
      setState(next)
      void saveDraftAttachments({ key: props.draftKey, files }).catch(() => {
        if (current.current.key !== props.draftKey) return
        const failed = {
          ...current.current,
          error: 'Draft attachments could not be saved in this browser.',
        }
        current.current = failed
        setState(failed)
      })
    },
    [props.draftKey],
  )
  return {
    attachments: state.key === props.draftKey ? state.files : [],
    setAttachments,
    ready: state.key === props.draftKey && state.ready,
    error: state.key === props.draftKey ? state.error : null,
  }
}
