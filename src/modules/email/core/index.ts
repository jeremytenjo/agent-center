export {
  emailAgentPickPrompt,
  emailAgentPlanPrompt,
  emailBodyText,
  parseModelJson,
  runEmailAgentSearch,
  threadBodyText,
} from './emailAgentSearch/emailAgentSearch'
export {
  connectEmailCliAccount,
  disconnectEmailAccount,
  findEmailAccount,
  listEmailAccounts,
} from './emailAccounts/emailAccounts'
export {
  contactSearchFailure,
  mergeEmailContacts,
  searchEmailContacts,
  toEmailContacts,
  type PeopleSearchResponse,
} from './emailContacts/emailContacts'
export {
  extractContactPhotos,
  getEmailContactPhoto,
  isAllowedContactPhotoUrl,
  listEmailContactPhotos,
  type PeoplePhotoPerson,
} from './emailContactPhotos/emailContactPhotos'
export {
  archiveEmailThread,
  buildEmailQuery,
  buildRawEmail,
  getEmailAttachment,
  getEmailThread,
  listEmailThreads,
  modifyEmailThreadLabels,
  replyEmailThread,
  sendEmailMessage,
  trashEmailThread,
  untrashEmailThread,
  unarchiveEmailThread,
} from './emailOperations/emailOperations'
export {
  EMAIL_NOTIFICATION_SOURCE,
  listEmailNotifications,
  mergeEmailThreadNotifications,
  setEmailNotificationsArchived,
  setEmailNotificationsRead,
  syncEmailNotifications,
  type EmailNotification,
} from './emailNotifications/emailNotifications'
export {
  findEmailAttachment,
  parseEmailPayload,
  type GmailHeader,
  type GmailPart,
  type ParsedEmailAttachment,
} from './parseEmailPayload/parseEmailPayload'
export {
  getEmailSettings,
  readEmailSettings,
  resolveEmailAgentModel,
  updateEmailSettings,
} from './emailSettings/emailSettings'

export {
  readEmailSyncStatus,
  type EmailSyncStatus,
} from './emailSyncStatus/emailSyncStatus'
