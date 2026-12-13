import { openBuild } from './openBuild'

export default async function Command() {
  await openBuild({ build: 'everyday' })
}
