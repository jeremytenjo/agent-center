import type { PublishingAccount } from '../publishingAdapters/publishingAdapters'

/**
 * The message the Publish button sends a post's Content Agent: post to each
 * connected social account with computer use, and write the post into the
 * linked portfolio website repository.
 */
export function buildPublishMessage(props: {
  title: string
  path: string
  accounts: PublishingAccount[]
  /** Set for a publish the person scheduled: the agent runs without them watching. */
  scheduledAt?: string
  /** Known media file paths inside the post folder, to skip file discovery turns. */
  mediaPaths?: string[]
}): { message: string } {
  const connected = [
    ...new Map(props.accounts.map((item) => [item.id, item])).values(),
  ].filter((item) => item.connected)
  const social = connected.filter((item) => item.mode !== 'local')
  const portfolio = connected.find((item) => item.mode === 'local' && item.path)
  const hasX = social.some((item) => item.destination === 'x')
  const postFolder =
    props.path
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() ?? ''
  const accountLines = social.map((item) => {
    const handle = item.username ? '@' + item.username : item.displayName
    const url = item.profileUrl ? ` (${item.profileUrl})` : ''
    const channels = item.channels?.length
      ? ` — channels: ${item.channels.map((ch) => (item.destination === 'reddit' ? 'r/' + ch : ch)).join(', ')}`
      : ''
    return `- ${item.destination}: ${handle}${url}${channels}`
  })
  const lines = [
    `Publish the post "${props.title}" (${props.path})${social.length || !portfolio ? ' using computer use' : ''}.`,
    ...(hasX && postFolder
      ? [`X text file (if present): content/x/${postFolder}.txt`]
      : []),
    ...(props.mediaPaths?.length ? [`Media files: ${props.mediaPaths.join(', ')}`] : []),
    '',
    ...(accountLines.length
      ? [
          'Connected social accounts:',
          ...accountLines,
          '',
          'Before posting on each platform, verify the signed-in browser account matches the username above. Attach any colocated media referenced in the post.',
        ]
      : portfolio
        ? []
        : [
            'Verify the signed-in browser account before posting and attach any colocated media referenced in the post.',
          ]),
    ...(portfolio
      ? [
          ...(accountLines.length ? [''] : []),
          `Also publish it to the portfolio website ${portfolio.profileUrl ?? portfolio.displayName}, whose repository is at ${portfolio.path}.`,
          "Read that repository's publishing.json, its AGENTS.md and the content docs they point to, then add the post there in the format, location and frontmatter they require.",
          "- Use a type that publishing.json lists for a collection; when the post's type is not listed, pick the closest one (for example an article for a launch post).",
          '- Images go where its docs say, within their size limit. Do not commit videos: upload them to the media host its docs describe, check the uploaded URL loads, and link that URL with a poster image.',
          "- Run the repository's content validation and tests, then commit only the files you added or changed and push to the branch publishing.json names so the site deploys.",
          `- Once the page loads, add a publication to this post's front matter: \`destination: ${portfolio.destination}\`, \`status: published\`, \`publishedAt\` (ISO time), \`url\` (the page URL) and \`verification: verified\`.`,
        ]
      : []),
    ...(props.scheduledAt
      ? [
          '',
          `The person scheduled this publish for ${props.scheduledAt} and approved it in Agent Center, so go ahead without asking for confirmation. If something blocks publishing, stop and explain what happened in this conversation.`,
        ]
      : []),
    '',
    "Once the post is published (whether you post it or the user confirms they posted it), update `status: published` in the post's front matter.",
  ]
  return { message: lines.join('\n') }
}
