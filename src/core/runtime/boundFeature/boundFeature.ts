/**
 * A feature agent's process is bound to one feature through `AC_FEATURE_ID`.
 * While bound, core refuses other features and turns off project-wide work
 * (publishing, content generation, activity reconciliation). This module is
 * the only place that reads or sets the binding, so the rule has one owner.
 *
 * It reads the environment on every call: tests and the MCP server change the
 * binding at runtime.
 */
export function readBoundFeature(): { featureId: string | undefined } {
  return { featureId: process.env.AC_FEATURE_ID?.trim() || undefined }
}

/** Binds this process to a feature. A process already bound to another feature is refused. */
export function bindFeature(props: { featureId: string }): void {
  const { featureId: bound } = readBoundFeature()
  if (bound && bound !== props.featureId) {
    throw new Error(
      `This process is already scoped to feature "${bound}" and cannot serve "${props.featureId}".`,
    )
  }
  process.env.AC_FEATURE_ID = props.featureId
}
