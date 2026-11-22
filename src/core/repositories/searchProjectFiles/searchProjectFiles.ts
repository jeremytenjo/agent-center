import { listProjectFiles } from '../projectFiles/projectFiles'

const limit = 20000
const excluded = new Set(['node_modules', '.git'])

export async function searchProjectFiles(props: { root: string }) {
  const pending = ['']
  const files: string[] = []
  let truncated = false
  while (pending.length) {
    const path = pending.shift()!
    const result = await listProjectFiles({ root: props.root, path }).catch(
      (error: unknown) => {
        if (!path) throw error
        return null
      },
    )
    if (!result) continue
    result.entries.forEach((entry) => {
      if (entry.type === 'directory') {
        if (!excluded.has(entry.name)) pending.push(entry.path)
      } else if (files.length < limit) files.push(entry.path)
      else truncated = true
    })
    if (truncated || pending.length > limit) {
      truncated = true
      break
    }
  }
  return { files, truncated }
}
