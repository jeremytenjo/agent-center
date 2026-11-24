/**
 * The authoring contract for Agent Center project files.
 *
 * Agent Center parses `agent-center.config.ts` and feature definitions
 * statically and never executes them, so this module exists only for
 * TypeScript, editors, and type checks in the project that owns those files.
 *
 * This file is the public type surface. `src/schemas/projectConfig.schema.ts`
 * remains the validation source of truth, and
 * `tests/projectSchemaContract.test.ts` fails typecheck when the two drift.
 */

export type ProjectConfigPreviewInput = {
  /** Legacy preview option that appends `--port <port>`. */
  script?: string
  /** Runs the named package.json script with `PORT` set. */
  npmScript?: string
  /** Advanced command; pair it with `args`. */
  command?: string
  args?: string[]
  envFile?: string
  env?: Record<string, string>
}

export type ProjectConfigInput = {
  preview?: ProjectConfigPreviewInput
  features?: {
    path?: string
  }
  workspaces?: {
    agentWorktrees?: boolean
  }
}

/**
 * Marks a declarative project config for Agent Center. The helper returns its
 * argument unchanged; Agent Center reads the object literal, not the call.
 */
export function defineAgentCenterConfig(props: ProjectConfigInput): ProjectConfigInput
