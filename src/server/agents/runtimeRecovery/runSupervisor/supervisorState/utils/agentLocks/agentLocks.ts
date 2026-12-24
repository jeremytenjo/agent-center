/** Runs actions for one id one at a time, in the order they were requested. */
export function createAgentLocks() {
  const locks = new Map<string, Promise<void>>()
  const withAgentLock = async <T>(id: string, action: () => Promise<T>): Promise<T> => {
    const prior = locks.get(id) ?? Promise.resolve()
    let release!: () => void
    const next = new Promise<void>((resolve) => {
      release = resolve
    })
    locks.set(id, next)
    await prior
    try {
      return await action()
    } finally {
      release()
      if (locks.get(id) === next) locks.delete(id)
    }
  }
  return { locks, withAgentLock }
}
