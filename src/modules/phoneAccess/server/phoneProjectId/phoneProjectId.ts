import { createHash } from 'node:crypto'

/** A stable id for a registered project in phone URLs, so paths never carry a directory. */
export function phoneProjectId(props: { directory: string }): { id: string } {
  return {
    id: createHash('sha256').update(props.directory).digest('hex').slice(0, 16),
  }
}
