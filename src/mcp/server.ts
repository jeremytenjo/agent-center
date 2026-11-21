import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'

import { createFeatureManagerServer } from './createServer/createServer'

function readArg(props: { argv: string[]; name: string }): string | undefined {
  const index = props.argv.findIndex((argument) => argument === `--${props.name}`)
  if (index >= 0) return props.argv[index + 1]
  const prefixed = props.argv.find((argument) => argument.startsWith(`--${props.name}=`))
  return prefixed?.slice(`--${props.name}=`.length)
}

const root = readArg({ argv: process.argv.slice(2), name: 'root' }) ?? process.env.FM_ROOT
const featureId =
  readArg({ argv: process.argv.slice(2), name: 'feature' }) ?? process.env.FM_FEATURE_ID

const { server, root: repositoryRoot } = await createFeatureManagerServer({
  cwd: process.cwd(),
  ...(root ? { root } : {}),
  ...(featureId ? { featureId } : {}),
})

const transport = new StdioServerTransport()
await server.connect(transport)

process.stderr.write(
  `Feature Manager MCP server ready (root: ${repositoryRoot}${featureId ? `, feature: ${featureId}` : ''}).\n`,
)

const shutdown = async (): Promise<void> => {
  await server.close()
  process.exit(0)
}

process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
