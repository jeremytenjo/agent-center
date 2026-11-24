/**
 * Identity helpers. They give authored configs and feature definitions full
 * TypeScript inference and editor support without executing anything.
 *
 * The declarations and functions are owned by `packages/schemas`, which Agent
 * Center also installs into managed projects. Do not reimplement them here.
 */
export {
  defineAgentCenterConfig,
  defineDecision,
  defineEvaluation,
  defineFeature,
  defineProductionEvaluation,
  defineRubric,
  defineTask,
} from '../../packages/schemas/define.js'
