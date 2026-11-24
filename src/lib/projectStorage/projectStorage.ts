let projectScope = ''

export function setProjectStorageScope(props: { scope: string }): void {
  projectScope = props.scope
}

/** Browser storage is shared by origin, so include the repository identity. */
export function projectStorageKey(props: { key: string }): string {
  return projectScope ? `${props.key}:project:${projectScope}` : props.key
}
