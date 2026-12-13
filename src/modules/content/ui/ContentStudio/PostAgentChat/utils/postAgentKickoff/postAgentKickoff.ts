/** The first message of a post's Content Agent chat. */
export function postAgentKickoff(props: {
  title: string
  type?: string
  status: string
  featureId?: string
  path: string
}): string {
  return [
    `Let's work on the post "${props.title}" together.`,
    '',
    `- File: ${props.path}/index.md (media sits beside it)`,
    `- Type: ${props.type || 'not set'}`,
    `- Editorial status: ${props.status}`,
    `- Owner: ${props.featureId ? 'feature ' + props.featureId : 'the project'}`,
    '',
    'Read the post and its linked sources, then tell me in a few lines what it says, what is missing or unsupported, and what you would improve first. Edit the file directly when I ask you to. Leave the editorial status and publishing to me.',
  ].join('\n')
}
