import { loadFeatureDetail } from '../../core/features/loadFeatureDetail/loadFeatureDetail'
import {
  FeatureManagerError,
  ERROR_CODES,
  isFeatureManagerError,
} from '../../core/errors/FeatureManagerError'
import { resolveRepositoryRoot } from '../../core/repositories/featureRepository/resolveRepositoryRoot/resolveRepositoryRoot'
import { runDiscoveryCommand, runFeatureCommand } from '../commands/featureCommands'
import { runDecisionCommand, runQuestionCommand } from '../commands/decisionCommands'
import {
  runEvaluationCommand,
  runProductionCommand,
  runRubricCommand,
} from '../commands/qualityCommands'
import { runStatusCommand } from '../commands/statusCommands'
import { runBranchCommand } from '../commands/branchCommands'
import { runContextCommand, runTaskCommand } from '../commands/taskCommands'
import type { CommandResult } from '../commands/types'
import { getStringFlag, parseArgs, type ParsedArgs } from '../parseArgs/parseArgs'

const HELP = `Feature Manager CLI

Usage:
  fm <group> <command> [arguments] [--flags]

Status:
  fm status [--json]

Feature:
  fm feature list [--json]
  fm feature show <feature-id> [--json] [--no-repository]
  fm feature validate <feature-id> [--json]
  fm feature rename <feature-id> --title <text> [--json]
  fm feature archive <feature-id> --by <human> --reason <text> [--json]
  fm feature unarchive <feature-id> --by <human> --reason <text> [--json]
  fm feature approval <feature-id> [--json]
  fm feature approve <feature-id> --by <human> --confirm-human \\
    --confirm-problem --confirm-users --confirm-outcome --confirm-worth-building \\
    [--acknowledge AS-01] [--note <text>] [--skip-rubrics] [--json]
  fm feature section-approve <feature-id> --by <human> --confirm-human \\
    --section <summary|flow|architecture|tasks|evals|all> [--section ...] \\
    [--note <text>] [--json]

Discovery:
  fm discovery show <feature-id> [--json]

Tasks:
  fm task list <feature-id> [--json]
  fm task ready <feature-id> [--json]
  fm task show <task-id> [--feature <feature-id>] [--json]
  fm task claim <task-id> [--feature <feature-id>] --agent <name> [--session <id>] [--model <name>] [--provider <name>] [--json]
  fm task complete <task-id> [--feature <feature-id>] --agent <name> --session <id> [--note <text>] [--json]
  fm task release <task-id> [--feature <feature-id>] --agent <name> --session <id> [--force] [--json]
  fm task block <task-id> [--feature <feature-id>] --agent <name> --reason <text> [--json]
  fm task unblock <task-id> [--feature <feature-id>] --agent <name> [--json]
  fm task start-review <task-id> [--feature <feature-id>] --by <reviewer> [--json]
  fm task rework <task-id> [--feature <feature-id>] --by <reviewer> --reason <text> [--json]
  fm task reopen <task-id> [--feature <feature-id>] --by <human> --reason <text> [--json]
  fm task verify <task-id> [--feature <feature-id>] --by <reviewer> [--model <name>] [--provider <name>] [--note <text>] [--allow-self-review] [--json]
  fm task recover <feature-id> --older-than-minutes <n> --agent <name> [--json]

Context:
  fm context <task-id> --feature <feature-id> [--json]

Quality:
  fm rubric list <feature-id> [--json]
  fm rubric approve <feature-id> --rubric RUB-01 --by <human> --confirm-human [--json]
  fm eval list <feature-id> [--json]
  fm eval show <run-id> --feature <feature-id> [--json]
  fm eval record <feature-id> --input <file|-> [--json]
  fm eval promote <feature-id> <run-id> --by <human> --command <text> [--case-id RG-01] [--title <text>] [--json]
  fm production list <feature-id> [--json]
  fm production record <feature-id> --input <file|-> [--json]
  fm decision list <feature-id> [--json]
  fm decision show <decision-id> --feature <feature-id> [--json]
  fm decision dossier <feature-id> [--json]
  fm decision propose <feature-id> --input <file|-> [--agent <name>] [--by <human>] [--json]
  fm decision supersede <feature-id> --from D-02 --input <file|-> [--agent <name>] [--json]
  fm decision withdraw <feature-id> --draft D-05 [--agent <name>] [--json]
  fm decision reject <feature-id> --draft D-05 --by <human> --confirm-human [--note <text>] [--json]
  fm decision accept <feature-id> --draft D-05 --by <human> --confirm-human [--approve] [--note <text>] [--json]
  fm decision approve <feature-id> --decision D-01 --by <human> --confirm-human [--json]

Questions:
  fm question list <feature-id> [--json]
  fm question open <feature-id> --input <file|-> [--agent <name>] [--json]
  fm question propose-answer <feature-id> --id Q-01 --input <file|-> [--agent <name>] [--json]
  fm question answer <feature-id> --id Q-01 --answer <text> --by <human> --confirm-human [--json]
  fm question remove <feature-id> --id Q-01 --by <human> --confirm-human [--json]

Repository:
  fm architecture <feature-id> [--json]
  fm branch prune [--feature <feature-id>] [--dry-run] [--json]
    Removes agent worktrees and branches only for features the merge gate reports
    merged; keeps them while a feature is awaiting merge or a worktree is dirty.

Global:
  --root <path>   Repository root (defaults to FM_ROOT or the nearest repository root)
  --json          Stable JSON output
  --help          Show this help
  --version       Print the Feature Manager version

Exit codes:
  1 internal  2 usage  3 not found  4 validation  5 conflict/lifecycle  6 stale version  7 repository boundary
`

function resolveCommand(props: {
  args: ParsedArgs
}):
  | 'status'
  | 'feature'
  | 'discovery'
  | 'task'
  | 'context'
  | 'rubric'
  | 'eval'
  | 'production'
  | 'decision'
  | 'question'
  | 'architecture'
  | 'branch'
  | 'help' {
  const command = props.args.positionals[0]
  if (!command) return 'help'
  if (
    command === 'status' ||
    command === 'feature' ||
    command === 'discovery' ||
    command === 'task' ||
    command === 'context' ||
    command === 'rubric' ||
    command === 'eval' ||
    command === 'production' ||
    command === 'decision' ||
    command === 'question' ||
    command === 'architecture' ||
    command === 'branch'
  ) {
    return command
  }
  return 'help'
}

export async function runCli(props: {
  argv: string[]
  cwd: string
}): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const args = parseArgs({ argv: props.argv })
  const wantsJson = args.flags.json === true
  const wantsHelp = args.flags.help === true || args.positionals[0] === 'help'
  const wantsVersion = args.flags.version === true

  if (wantsVersion) {
    return { exitCode: 0, stdout: '0.1.0\n', stderr: '' }
  }
  if (wantsHelp) {
    return { exitCode: 0, stdout: `${HELP}\n`, stderr: '' }
  }

  try {
    const command = resolveCommand({ args })
    if (command === 'help') {
      throw new FeatureManagerError({
        code: ERROR_CODES.invalidArguments,
        message: `Unknown command: ${args.positionals.join(' ') || '(empty)'}. Run fm --help.`,
      })
    }

    const repository = await resolveRepositoryRoot({
      cwd: props.cwd,
      ...(getStringFlag({ args, name: 'root' })
        ? { root: getStringFlag({ args, name: 'root' }) }
        : {}),
    })

    let result: CommandResult
    if (command === 'status') {
      result = await runStatusCommand({ root: repository.root, args })
    } else if (command === 'feature') {
      result = await runFeatureCommand({ root: repository.root, args })
    } else if (command === 'discovery') {
      result = await runDiscoveryCommand({ root: repository.root, args })
    } else if (command === 'task') {
      result = await runTaskCommand({ root: repository.root, args, cwd: props.cwd })
    } else if (command === 'context') {
      result = await runContextCommand({ root: repository.root, args })
    } else if (command === 'rubric') {
      result = await runRubricCommand({ root: repository.root, args })
    } else if (command === 'eval') {
      result = await runEvaluationCommand({ root: repository.root, args })
    } else if (command === 'production') {
      result = await runProductionCommand({ root: repository.root, args })
    } else if (command === 'decision') {
      result = await runDecisionCommand({ root: repository.root, args })
    } else if (command === 'question') {
      result = await runQuestionCommand({ root: repository.root, args })
    } else if (command === 'branch') {
      result = await runBranchCommand({ root: repository.root, args })
    } else {
      const featureId = args.positionals[1]
      if (!featureId) {
        throw new FeatureManagerError({
          code: ERROR_CODES.invalidArguments,
          message: 'A feature id is required. Example: fm architecture user-onboarding',
        })
      }
      const { detail } = await loadFeatureDetail({
        root: repository.root,
        featureId,
        includeRepository: true,
      })
      result = {
        data: {
          featureId,
          planVersion: detail.planVersion,
          repository: detail.repository,
          findings: detail.validation.findings.filter(
            (finding) => finding.source === 'repository',
          ),
        },
        human: detail.repository
          ? [
              `Architecture for ${featureId}  plan ${detail.planVersion}`,
              `Planned files: ${detail.repository.plannedFiles.length}`,
              `Present: ${detail.repository.plannedFiles.filter((file) => file.status === 'present').length}`,
              `Expected (create): ${detail.repository.plannedFiles.filter((file) => file.status === 'expected').length}`,
              `Unexpected: ${detail.repository.plannedFiles.filter((file) => file.status === 'unexpected_present').length}`,
              `Missing: ${detail.repository.plannedFiles.filter((file) => file.status === 'missing').length}`,
              `Unplanned dependencies: ${detail.repository.unplannedFiles.length}`,
            ].join('\n')
          : `No repository comparison available for ${featureId}.`,
      }
    }

    return {
      exitCode: 0,
      stdout: `${wantsJson ? JSON.stringify(result.data, null, 2) : result.human}\n`,
      stderr: '',
    }
  } catch (error) {
    if (isFeatureManagerError(error)) {
      return {
        exitCode: error.exitCode,
        stdout: wantsJson ? `${JSON.stringify(error.toJSON(), null, 2)}\n` : '',
        stderr: wantsJson ? '' : `Error [${error.code}]: ${error.message}\n`,
      }
    }
    const message = error instanceof Error ? error.message : String(error)
    return {
      exitCode: 1,
      stdout: wantsJson
        ? `${JSON.stringify({ error: { code: ERROR_CODES.internal, message } }, null, 2)}\n`
        : '',
      stderr: wantsJson ? '' : `Error [${ERROR_CODES.internal}]: ${message}\n`,
    }
  }
}
