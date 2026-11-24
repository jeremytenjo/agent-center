/**
 * Identity helper for Agent Center project configs.
 *
 * Agent Center statically parses the object literal passed to this function and
 * never imports or executes the file. The function only exists so a config can
 * express its type without a cast.
 */
export function defineAgentCenterConfig(props) {
  return props
}
