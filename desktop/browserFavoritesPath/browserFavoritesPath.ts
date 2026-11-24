import { createHash } from 'node:crypto'
import path from 'node:path'

/** Favorites are stored per project so another project's pages never leak in. */
export function browserFavoritesPath(props: {
  userData: string
  project: string
}): string {
  const scope = props.project || 'home'
  const name = createHash('sha256').update(scope).digest('hex').slice(0, 16)
  return path.join(props.userData, 'browser-favorites', `${name}.json`)
}
