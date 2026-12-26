import { runGitSync } from '../../core/git/runGit/runGit'
import { resolve } from 'node:path'

import { loadFeatureDetail } from '../../core/features/loadFeatureDetail/loadFeatureDetail'
import {
  AgentCenterError,
  ERROR_CODES,
  isAgentCenterError,
} from '../../core/errors/AgentCenterError'
import { resolveRepositoryRoot } from '../../core/repositories/featureRepository/resolveRepositoryRoot/resolveRepositoryRoot'
import { runDiscoveryCommand, runFeatureCommand } from '../commands/featureCommands'
import { runDecisionCommand } from '../commands/decisionCommands'
import { runQuestionCommand } from '../commands/questionCommands'
import { runMergeCommand } from '../commands/mergeCommand/mergeCommand'
import {
  runEvaluationCommand,
  runProductionCommand,
  runRubricCommand,
} from '../commands/qualityCommands'
import { runStatusCommand } from '../commands/statusCommands'
import { runBranchCommand } from '../commands/branchCommands'
import { runExternalActivityCommand } from '../commands/externalActivityCommands'
import { runContentCommand } from '../../modules/content/cli/contentCommand/contentCommand'
import { runWritingCommand } from '../../modules/content/cli/writingCommand/writingCommand'
import { runKnowledgeCommand } from '../commands/knowledgeCommand/knowledgeCommand'
import { runActivityCommand } from '../commands/activityCommands'
import { runGitActivityCommand } from '../commands/gitActivityCommand/gitActivityCommand'
import { runDatabaseCommand } from '../commands/databaseCommands'
import { runContextCommand, runTaskCommand } from '../commands/taskCommands'
import type { CommandResult } from '../commands/types'
import { getStringFlag, parseArgs, type ParsedArgs } from '../parseArgs/parseArgs'

const HELP = `Agent Center CLI

Usage:
  ac <group> <command> [arguments] [--flags]

Status:
  ac status [--json]

Feature:
  ac feature list [--json]
  ac feature show <feature-id> [--json] [--no-repository]
  ac feature validate <feature-id> [--json]
  ac feature rename <feature-id> --title <text> [--json]
  ac feature archive <feature-id> --by <human> --reason <text> [--json]
  ac feature unarchive <feature-id> --by <human> --reason <text> [--json]
  ac feature approval <feature-id> [--json]
  ac feature approve <feature-id> --by <name> --confirm-human|--agent-approved \\
    --confirm-problem --confirm-users --confirm-outcome --confirm-worth-building \\
    [--acknowledge AS-01] [--note <text>] [--skip-rubrics] [--json]
  ac feature section-approve <feature-id> --by <name> --confirm-human|--agent-approved \\
    --section <summary|flow|architecture|tasks|evals|all> [--section ...] \\
    [--note <text>] [--json]

  ac merge <feature-id> --by <name> --confirm-human|--agent-approved [--json]
    Approves the open merge review and merges it into local main in one step.

  --confirm-human records the person's approval. --agent-approved records an
  agent's own decision; it succeeds only when features.autonomy in
  agent-center.config.ts lets agents decide that kind, or the person handed
  this item to the agent from the chat.

Discovery:
  ac discovery show <feature-id> [--json]

Tasks:
  ac task list <feature-id> [--json]
  ac task ready <feature-id> [--json]
  ac task show <task-id> [--feature <feature-id>] [--json]
  ac task claim <task-id> [--feature <feature-id>] --agent <name> [--session <id>] [--model <name>] [--provider <name>] [--json]
  ac task complete <task-id> [--feature <feature-id>] --agent <name> --session <id> [--note <text>] [--json]
  ac task release <task-id> [--feature <feature-id>] --agent <name> --session <id> [--force] [--json]
  ac task block <task-id> [--feature <feature-id>] --agent <name> --reason <text> [--json]
  ac task unblock <task-id> [--feature <feature-id>] --agent <name> [--json]
  ac task start-review <task-id> [--feature <feature-id>] --by <reviewer> [--json]
  ac task rework <task-id> [--feature <feature-id>] --by <reviewer> --reason <text> [--json]
  ac task reopen <task-id> [--feature <feature-id>] --by <name> --reason <text> [--agent-approved] [--json]
  ac task verify <task-id> [--feature <feature-id>] --by <reviewer> [--model <name>] [--provider <name>] [--note <text>] [--allow-self-review] [--json]
  ac task recover <feature-id> --older-than-minutes <n> --agent <name> [--json]

Context:
  ac context <task-id> --feature <feature-id> [--json]

Quality:
  ac rubric list <feature-id> [--json]
  ac rubric approve <feature-id> --rubric RUB-01 --by <name> --confirm-human|--agent-approved [--json]
  ac eval list <feature-id> [--json]
  ac eval show <run-id> --feature <feature-id> [--json]
  ac eval record <feature-id> --input <file|-> [--json]
  ac eval promote <feature-id> <run-id> --by <human> --command <text> [--case-id RG-01] [--title <text>] [--json]
  ac production list <feature-id> [--json]
  ac production record <feature-id> --input <file|-> [--json]
  ac decision list <feature-id> [--json]
  ac decision show <decision-id> --feature <feature-id> [--json]
  ac decision dossier <feature-id> [--json]
  ac decision propose <feature-id> --input <file|-> [--agent <name>] [--by <human>] [--json]
  ac decision supersede <feature-id> --from D-02 --input <file|-> [--agent <name>] [--json]
  ac decision withdraw <feature-id> --draft D-05 [--agent <name>] [--json]
  ac decision reject <feature-id> --draft D-05 --by <name> --confirm-human|--agent-approved [--note <text>] [--json]
  ac decision accept <feature-id> --draft D-05 --by <name> --confirm-human|--agent-approved [--no-approve] [--note <text>] [--json]
  ac decision approve <feature-id> --decision D-01 --by <name> --confirm-human|--agent-approved [--json]

Questions:
  ac question list <feature-id> [--json]
  ac question open <feature-id> --input <file|-> [--agent <name>] [--json]
  ac question propose-answer <feature-id> --id Q-01 --input <file|-> [--agent <name>] [--json]
  ac question answer <feature-id> --id Q-01 --answer <text> --by <name> --confirm-human|--agent-approved [--json]
  ac question remove <feature-id> --id Q-01 --by <name> --confirm-human|--agent-approved [--json]

Repository:
  ac architecture <feature-id> [--json]
  ac branch prune [--feature <feature-id>] [--dry-run] [--json]
    Removes agent worktrees and branches only for features the merge gate reports
    merged; keeps them while a feature is awaiting merge or a worktree is dirty.

Database:
  ac database status [--json]     Location, settings, FTS5, integrity and migrations
  ac database check [--json]      Full integrity check; exits 8 when damaged
  ac database migrate [--json]    Apply pending migrations
  ac database backup [--output <file>] [--json]

Development activity:
  ac activity status [--json]
  ac activity projects [--json]
  ac activity reassociate <project-id> --root <path> [--json]
  ac activity reconcile [--json]
  ac activity prune [--days <days>] [--json]
  ac activity events --root <checkout> [--feature <feature-id>] [--json]
  ac activity context <conversation-id> --root <checkout> [--feature <feature-id>] [--json]
  ac activity delete-context <conversation-id> --root <checkout> [--feature <feature-id>] --confirm-human
  ac activity git reconcile | events | suggestions [--root <checkout>] [--json]
  ac activity git events [--feature <id>] [--conversation <id>] [--revision <oid>]
    [--session <id>] [--repository-id <id>] [--ref <full-ref>] [--since <iso>] [--until <iso>]
    [--implementation-only] [--include-context] [--limit <count>]
  ac activity git range <from-oid> <to-oid> | reachability --revision <oid>
  ac activity git confirm | reject --revision <oid> --session <id>
    [--replacement-session <id>]
  ac activity external list | detect | poll | command [--json]
  ac activity external schedule <install|repair|remove|status> [--confirm-schedule]
  ac activity external <status|enable|disable> <integration> [--json]
  ac activity external policy <integration> <individual|registered|trusted>
    [--directory <absolute-directory>] [--inherit-worktrees]
  ac activity external <authorize|revoke> <integration> --root <checkout>
    [--owner <linked-checkout>] [--feature <feature-id>]
  ac activity external <install|repair|remove> <integration> --confirm-hooks
  ac activity external <import|reconcile> <integration> --root <checkout>
    [--since <ISO date>] [--until <ISO date>] [--transcript <native-path>] [--json]
  ac activity external bind <integration> <native-session> --root <checkout>

Content:
  ac content list [--all | --project <id>] [--feature <id>]
    [--type <type>] [--status <status>] [--tag <tag>] [--context <id>]
    [--since <ISO time>] [--until <ISO time>] [--search <phrase>] [--limit <n>] [--offset <n>]
  ac content show | evidence <id> [--project <id>]
  ac content create --title <title> --type <type> [--feature <id>]
    [--fields <JSON object>] [--body <text> | --body-file <file>] [--slug <slug>]
  ac content update <id> --expected <token> [--fields <JSON object>] [--body <text> | --body-file <file>]
  ac content rename <id> --expected <token> --slug <slug>
  ac content reassociate <id> --expected <token> --feature <id> | --standalone
  ac content archive | restore <id> --expected <token> [--status <status>]
  ac content attach <id> --expected <token> --name <filename> --file <local-file>
  ac content rename-media <id> --expected <token> --name <filename> --to <filename>
  ac content remove <id> --expected <token> --confirm-human
  ac content remove-media <id> --expected <token> --name <filename> --confirm-human
  ac content rebuild [--project <id>]

Writing profiles and strategies:
  ac writing <operation> [--data <JSON object> | --data-file <file>] [--json]
  ac writing example.create --data-file <metadata.json> --text-file <example.md>
  Operations include profile.list, profile.create, profile.get, example.list,
  preference.list, feedback.list, strategy.list, context.resolve and brand.inspect.
  See docs/writing-profiles.md for request fields and all operations.

Development knowledge:
  ac knowledge create [--feature <id>] [--title <text>]
  ac knowledge list | show <context-id>
  ac knowledge associate <context-id> --feature <id> | --standalone
  ac knowledge link-conversation <context-id> <conversation-id> [--feature <source-feature>]
  ac knowledge link-revision <context-id> <revision> [--repository-id <id>]
  ac knowledge refresh <context-id>
  ac knowledge extract <context-id> --authorize-model-use [--model <configured-id>] [--completed-only] [--input-budget <bytes>]
  ac knowledge consolidate <context-id> --authorize-model-use [--model <configured-id>] [--input-budget <bytes>]
  ac knowledge search [<phrase>] [--context <id>] [--feature <id>] [--type <type>]
    [--conversation <id>] [--revision <oid>] [--source <ref>] [--provenance <kind>]
    [--confidence <level>] [--completeness <status>] [--since <iso>] [--until <iso>] [--limit <n>]
  ac knowledge preview <context-id> [--record <id> ...]
  ac knowledge persist <context-id> --digest <reviewed-digest> [--record <id> ...]
  ac knowledge snapshot | index-snapshot <context-id> [--feature <owner-id>]

Global:
  --root <path>   Repository root (defaults to AC_ROOT or the nearest repository root)
  --json          Stable JSON output
  --help          Show this help
  --version       Print the Agent Center version

Exit codes:
  1 internal  2 usage  3 not found  4 validation  5 conflict/lifecycle  6 stale version  7 repository boundary  8 database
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
  | 'merge'
  | 'database'
  | 'activity'
  | 'knowledge'
  | 'content'
  | 'writing'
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
    command === 'branch' ||
    command === 'merge' ||
    command === 'activity' ||
    command === 'knowledge' ||
    command === 'content' ||
    command === 'writing' ||
    command === 'database'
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
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: `Unknown command: ${args.positionals.join(' ') || '(empty)'}. Run ac --help.`,
      })
    }

    if (command === 'activity' && args.positionals[1] === 'external') {
      const result = await runExternalActivityCommand({ args, cwd: props.cwd })
      return {
        exitCode: 0,
        stdout: `${wantsJson ? JSON.stringify(result.data, null, 2) : result.human}\n`,
        stderr: '',
      }
    }

    if (command === 'activity' && args.positionals[1] === 'git') {
      const root = resolve(
        props.cwd,
        getStringFlag({ args, name: 'root' }) ?? process.env.AC_ROOT ?? '.',
      )
      const result = await runGitActivityCommand({ root, args })
      return {
        exitCode: 0,
        stdout: `${wantsJson ? JSON.stringify(result.data, null, 2) : result.human}\n`,
        stderr: '',
      }
    }

    if (command === 'database') {
      // The database lives outside repositories, so this also runs outside one.
      const repositoryRoot = await resolveRepositoryRoot({
        cwd: props.cwd,
        ...(getStringFlag({ args, name: 'root' })
          ? { root: getStringFlag({ args, name: 'root' }) }
          : {}),
      }).then(
        (repository) => repository.root,
        // Outside an Agent Center project, still keep the database out of the
        // Git repository the command runs in.
        () => {
          const git = runGitSync({
            root: props.cwd,
            args: ['rev-parse', '--show-toplevel'],
          })
          return (git.ok && git.stdout) || undefined
        },
      )
      const result = await runDatabaseCommand({ args, repositoryRoot })
      return {
        exitCode: 0,
        stdout: `${wantsJson ? JSON.stringify(result.data, null, 2) : result.human}\n`,
        stderr: '',
      }
    }

    const explicitRoot = getStringFlag({ args, name: 'root' })
    const projectGit =
      (command === 'knowledge' || command === 'content' || command === 'writing') &&
      !explicitRoot &&
      !process.env.AC_ROOT
        ? runGitSync({ root: props.cwd, args: ['rev-parse', '--show-toplevel'] })
        : undefined
    const commandRoot = explicitRoot ?? (projectGit?.ok ? projectGit.stdout : undefined)
    const repository = await resolveRepositoryRoot({
      cwd: props.cwd,
      ...(commandRoot ? { root: commandRoot } : {}),
    })

    const result = await runProjectCommand({
      command,
      args,
      cwd: props.cwd,
      root: repository.root,
    })
    return {
      exitCode: 0,
      stdout: `${wantsJson ? JSON.stringify(result.data, null, 2) : result.human}\n`,
      stderr: '',
    }
  } catch (error) {
    if (isAgentCenterError(error)) {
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

async function runProjectCommand({
  command,
  args,
  cwd,
  root,
}: {
  command: ReturnType<typeof resolveCommand>
  args: ReturnType<typeof parseArgs>
  cwd: string
  root: string
}): Promise<CommandResult> {
  let result: CommandResult
  if (command === 'status') {
    result = await runStatusCommand({ root, args })
  } else if (command === 'activity') {
    result = await runActivityCommand({ root, args })
  } else if (command === 'content') {
    result = await runContentCommand({ root, cwd, args })
  } else if (command === 'writing') {
    result = await runWritingCommand({ root, cwd, args })
  } else if (command === 'knowledge') {
    result = await runKnowledgeCommand({ root, args })
  } else if (command === 'feature') {
    result = await runFeatureCommand({ root, args })
  } else if (command === 'discovery') {
    result = await runDiscoveryCommand({ root, args })
  } else if (command === 'task') {
    result = await runTaskCommand({ root, args, cwd })
  } else if (command === 'context') {
    result = await runContextCommand({ root, args })
  } else if (command === 'rubric') {
    result = await runRubricCommand({ root, args })
  } else if (command === 'eval') {
    result = await runEvaluationCommand({ root, args })
  } else if (command === 'production') {
    result = await runProductionCommand({ root, args })
  } else if (command === 'decision') {
    result = await runDecisionCommand({ root, args })
  } else if (command === 'question') {
    result = await runQuestionCommand({ root, args })
  } else if (command === 'branch') {
    result = await runBranchCommand({ root, args })
  } else if (command === 'merge') {
    result = await runMergeCommand({ root, args })
  } else {
    const featureId = args.positionals[1]
    if (!featureId) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'A feature id is required. Example: ac architecture user-onboarding',
      })
    }
    const { detail } = await loadFeatureDetail({
      root,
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

  return result
}
