/** The parts of a Rollup output file the precache choice reads. */
export type PrecacheBundleFile =
  | {
      type: 'chunk'
      fileName: string
      isEntry: boolean
      imports: string[]
      dynamicImports: string[]
      viteMetadata?: { importedCss: Set<string> }
    }
  | { type: 'asset'; fileName: string }

/** Fonts the app shows in Latin text; other scripts load on first use. */
const startupFont = /^assets\/(inter|jetbrains-mono)-latin-wght-normal-[\w-]+\.woff2$/

/**
 * The build files the phone's service worker installs up front: what the app
 * needs to start (the entry, what the entry loads, and their static imports
 * and styles) plus the Latin fonts. Pages, panels and syntax grammars are
 * cached the first time they load, so a new build costs a phone only its
 * startup files instead of every chunk.
 */
export function phonePrecacheFiles(bundle: Record<string, PrecacheBundleFile>): string[] {
  const chunks = new Map(
    Object.values(bundle)
      .filter((file) => file.type === 'chunk')
      .map((chunk) => [chunk.fileName, chunk]),
  )
  const files = new Set<string>()
  const visit = (fileName: string): void => {
    const chunk = chunks.get(fileName)
    if (!chunk || files.has(fileName)) return
    files.add(fileName)
    chunk.viteMetadata?.importedCss.forEach((css) => files.add(css))
    chunk.imports.forEach(visit)
  }
  for (const chunk of chunks.values()) {
    if (!chunk.isEntry) continue
    visit(chunk.fileName)
    chunk.dynamicImports.forEach(visit)
  }
  for (const file of Object.values(bundle))
    if (file.type === 'asset' && startupFont.test(file.fileName)) files.add(file.fileName)
  return [...files]
    .filter((fileName) => fileName.startsWith('assets/'))
    .sort()
    .map((fileName) => `/${fileName}`)
}
