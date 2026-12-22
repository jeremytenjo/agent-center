/** The changed-file count previewed in the source control menu. */
export function changedFilesLabel(count: number | undefined): string | null {
  if (count === undefined) return null
  if (count === 0) return 'No changed files'
  return count === 1 ? '1 changed file' : `${count} changed files`
}
