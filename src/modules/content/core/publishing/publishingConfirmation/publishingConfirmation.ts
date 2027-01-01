/**
 * Account setup actions the person starts from Content Studio settings: adding,
 * selecting or removing a social account and linking or unlinking a portfolio. They run
 * without a native confirmation dialog because they publish nothing and the
 * click already says what to do. They still go through the desktop host, so a
 * page outside Agent Center cannot run them.
 */
const UNCONFIRMED_OPERATIONS = new Set([
  'connect-browser',
  'connect-portfolio',
  'update-account-channels',
  'disconnect',
  'select-for-project',
  'remove-from-project',
])

/** Whether the desktop host shows a confirmation before running a request. */
export function publishingNeedsConfirmation(input: unknown) {
  const operation =
    input && typeof input === 'object' && 'operation' in input
      ? (input as { operation: unknown }).operation
      : undefined
  return !(typeof operation === 'string' && UNCONFIRMED_OPERATIONS.has(operation))
}
