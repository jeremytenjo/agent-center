/** Markdown files a tab can show as a rendered preview. */
export const isMarkdownPath = (path: string): boolean =>
  /\.(?:md|markdown|mdx)$/i.test(path)
