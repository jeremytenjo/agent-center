/**
 * The content module's public core API: what Agent Center's own core, CLI,
 * server and desktop host may use. Code outside `src/modules/content` imports
 * the module only through these entry points (see tests/architecture.test.ts).
 */
export { isEditorialContentPath } from './content/isEditorialContentPath/isEditorialContentPath'
export { discoverContentOpportunities } from './content/discoverContentOpportunities/discoverContentOpportunities'
export { processAutomaticChangelog } from './content/contentGenerationPolicy/contentGenerationPolicy'
export { reconcileContent } from './content/contentIndex/contentIndex'
export { resolveContentProjects } from './content/resolveContentProjects/resolveContentProjects'
export { contentError } from './content/contentRepository/utils/contentFiles'
export { checkContentDirectory } from './content/checkContentDirectory/checkContentDirectory'
export { checkMediaBytes } from './content/contentRepository/utils/contentMarkdown'
export {
  runPublishingWorker,
  schedulePublishingWorker,
} from './publishing/runPublishingWorker/runPublishingWorker'
export { defaultPublishingRegistry } from './publishing/defaultPublishingRegistry/defaultPublishingRegistry'
export { publishingOAuth } from './publishing/publishingOAuth/publishingOAuth'
export { writePublishingCredential } from './publishing/publishingCredentials/publishingCredentials'
