/** The content module's UI, opened from the workspace. */
export { ContentStudio } from './ContentStudio/ContentStudio'
/** Content Studio settings in the Agent Center settings page. */
export { ContentStudioSettings } from './SocialAccounts/ContentStudioSettings'
/** Quick post lookup and open helpers for the workspace command palette. */
export {
  listStudioPosts,
  requestOpenStudioPost,
  type StudioPostSummary,
} from './ContentStudio/utils/openStudioPost/openStudioPost'
