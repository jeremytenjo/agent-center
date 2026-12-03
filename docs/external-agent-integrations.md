# External agent integrations

Agent Center collects local coding-agent activity in the same SQLite database, development sessions, event log, and preserved conversation store used by its own agents. Integrations are enabled independently and use an explicit authorization policy. The CLI needs no running Electron window or project server, and the collector makes no model or network requests.

## Connect a workspace

Run these commands from a checkout of Agent Center. Substitute the absolute root of the checkout you want to collect.

```sh
npm run ac -- activity external detect
npm run ac -- activity external authorize codex --root /path/to/checkout
npm run ac -- activity external enable codex
npm run ac -- activity external status codex --root /path/to/checkout
npm run ac -- activity external install codex --confirm-hooks
```

### Authorization policies

| Scope        | Eligible workspaces                                                                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `individual` | Explicitly authorized checkouts or standalone directories. This is the default for existing and new installations.                                                                   |
| `registered` | Git checkouts in the current Agent Center profile’s Projects list, plus individually authorized workspaces.                                                                          |
| `trusted`    | Git repository roots under explicitly selected directories, plus individually authorized workspaces. Each trusted directory is resolved and checked against its filesystem identity. |

```sh
npm run ac -- activity external policy codex registered --inherit-worktrees
npm run ac -- activity external policy claude-code trusted --directory /path/to/dev
npm run ac -- activity external policy codex individual
npm run ac -- activity external revoke codex --root /path/to/excluded-checkout
```

The policy command replaces the scope and accepts repeated `--directory` flags in trusted mode. It preserves individual authorizations and exclusions. New eligible checkouts can be collected without reauthorization. A revocation excludes the checkout even under a broader policy. Run `authorize` for that checkout to clear its exclusion. Disabling an integration pauses collection. Both actions preserve already collected history.

With `--inherit-worktrees`, Agent Center verifies the common Git directory, registered worktree path, branch and owning feature. Legacy feature-agent worktrees also require the saved agent relationship. A verified worktree appears under its owner's project with a separate workspace identity. Other linked worktrees can be individually authorized, with optional `--owner /path/to/owning-checkout` and `--feature <feature-id>`. Shared Git remote URLs confer no authorization. Trusted-directory discovery skips symlink entries and bounds its scan. A hook or a direct reconciliation can still find an authorized checkout outside that scan’s depth limit. After a checkout moves, reauthorize it to update its explicit scan path. Use `ac activity reassociate` for explicit project ID recovery after a cross-filesystem move.

### Hook and schedule recovery

Hook installation and repair require `--confirm-hooks`. Agent Center publishes a compiled collector in its profile and edits its marked entries in the provider's settings. User hooks are retained. Run `activity external status <integration>` to detect stale commands, incomplete hook registrations, or a missing collector. Run `activity external repair <integration> --confirm-hooks` from the current installation to rebuild and update the hook. Use `activity external remove <integration> --confirm-hooks` to remove the marked entries. For a read or edit error, check the provider’s settings JSON and permissions. In Codex, review the commands in `/hooks` when prompted. A changed command may need another review. [Codex hook trust and review](https://learn.chatgpt.com/docs/hooks)

On macOS, `activity external schedule install --confirm-schedule` installs one LaunchAgent for the current profile. launchd starts it when loaded and schedules reconciliation every two minutes while the user is signed in. `schedule status` shows whether the agent is loaded, whether its command is stale, and the last process exit code when launchd supplies it. Use `schedule repair --confirm-schedule` to refresh paths or `schedule remove --confirm-schedule` to unload and remove it. If the data profile moves, remove the old profile's schedule using its former `AGENT_CENTER_USER_DATA` value and install a schedule from the new profile. On other systems, `activity external command` prints the command for a local scheduler.

## Compatibility and collection modes

| Provider and client                                                | Collection mode                                                                                                    | Verification                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex CLI 0.172.0                                                  | Rollout JSONL and managed `UserPromptSubmit` and `Stop` hooks                                                      | **Partially supported.** The installed CLI wrote an isolated rollout on a signed-out run. The rollout reconciled. Hook delivery remained pending in that run. Hook delivery and message capture are fixture verified and await a trusted, authenticated turn.                                 |
| Codex VS Code 26.51123.91003                                       | Local rollout import and periodic reconciliation                                                                   | **Fixture verified.** Extension detected. Authenticated conversation capture and live hooks await manual verification.                                                                                                                                                                        |
| Claude Code CLI 2.1.332                                            | Project JSONL and managed prompt, stop, pre-compaction and session-end hooks                                       | **Runtime verified for prompt and session end.** The installed CLI invoked both lifecycle events in a fresh profile. Agent Center preserved the test prompt with live provenance. Authenticated response capture, `Stop`, and `PreCompact` await manual verification.                         |
| Claude Code VS Code 1.0.109 and 2.1.334                            | Local project JSONL and periodic reconciliation                                                                    | **Fixture verified.** Both extensions detected. Authenticated conversation capture and live hooks await manual verification.                                                                                                                                                                  |
| Antigravity IDE 2.36.0                                             | Local transcript import, supported global `Stop` hook or manual session binding                                    | **Fixture verified.** IDE detected. Authenticated transcript and native hook delivery await manual verification.                                                                                                                                                                              |
| Antigravity CLI 1.0.7                                              | Local transcript import and supported global `Stop` hook                                                           | **Awaiting manual verification.** An isolated invocation reached authentication and produced no transcript.                                                                                                                                                                                   |
| DeepSeek Harness CLI 0.2.2-rc.5                                    | Raw or Zstandard-compressed v4 JSONL import                                                                        | **Runtime verified for a local failure-path session.** The installed headless CLI wrote v4 history. Agent Center preserved the test prompt, development session and failure event. Raw and compressed append behavior is fixture verified. Authenticated responses await a signed-in test.    |
| DeepSeek Harness CLI 0.2.3-alpha.3                                 | Opt-in native schema 3 SQLite history and periodic reconciliation                                                  | **Runtime verified for a local failure-path session.** The released backend wrote the database. Agent Center imported the prompt, development session and failure event, skipped it on the next scan, and preserved the database checksum. Authenticated responses await manual verification. |
| DeepSeek desktop and web                                           | v4 history import when retained locally                                                                            | **Fixture verified.** Desktop 0.2.2-rc.5 detected. Independent authenticated desktop and web turns await manual verification.                                                                                                                                                                 |
| DeepSeek SQLite schema 1 or 2, cold archives, or foreign databases | Schema 1 and 2 and unrecognized databases are unsupported. Cold payloads require a provider restore before import. | **Unsupported.** The collector skips these payloads and reports the condition.                                                                                                                                                                                                                |

Managed hooks are available on POSIX hosts. Hook-driven records use live provenance. Scheduled imports use historical provenance and see history that remains on disk at scan time. Antigravity requires verified workspace evidence and some versions omit assistant response text. [Claude Code hooks](https://code.claude.com/docs/en/hooks), [Claude Code transcript storage](https://code.claude.com/docs/en/how-claude-code-works), [Antigravity hooks](https://antigravity.google/docs/hooks?tab=ide)

### DeepSeek native history

The reader targets the optional 0.2.3-alpha.3 SQLite backend, physical schema 3 and logical format v4. Default profiles continue to use JSONL. The session-search SQLite index is a separate derived database. Agent Center opens `$DSH_HOME/sessions/.segments/sessions.sqlite` in read-only mode, reads a consistent WAL snapshot, and never migrates or restores provider storage. It authorizes top-level sessions from workspace metadata before fetching payloads. Cursors track the database identity, native segment and last sequence, so unchanged sessions need no event-row decoding. Native session IDs and v4 message IDs deduplicate copies imported from JSONL. Agent Center excludes injected runtime context and skill-catalog messages even when DeepSeek stores them with the user role. [Released SQLite backend](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/session/session-persistence-sqlite/README.md), [Schema 3 SQL](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.3-alpha.3/packages/session/session-persistence-sqlite/resources/sql/schema/v3.sql)

## Import and recover activity

```sh
npm run ac -- activity external import claude-code --root /path/to/checkout --since 2026-11-01 --until 2026-12-01
npm run ac -- activity external bind antigravity <native-session-id> --root /path/to/checkout --client ide
npm run ac -- activity external reconcile antigravity --root /path/to/checkout
npm run ac -- activity events --root /path/to/checkout --json
npm run ac -- activity context <conversation-id> --root /path/to/checkout --json
```

Use `--transcript /path/to/native-source` to reconcile one recognized transcript or DeepSeek’s configured native SQLite database. The date range includes its lower boundary and excludes its upper boundary. Date-only values use UTC. A range has its own checkpoint so it cannot skip records in an unrestricted import. Antigravity accepts an explicit session binding when the transcript lacks workspace metadata. Only bind a native session when you know it belongs to the authorized workspace. A hook with multiple independent workspace roots is unresolved. The collector skips sessions with missing ownership evidence, secondary agents, and locations outside the approved checkout. Native sessions already recorded as Agent Center runs are excluded for integrations that share a transcript store.

Raw JSONL readers resume by byte offset, keep incomplete trailing records pending, recover after malformed records, and reset on source replacement or truncation. The reader checks file identity and a hash at the processed boundary before trusting an older offset. DeepSeek compressed logs skip unchanged files and resume JSON parsing at the stored uncompressed offset. A changed compressed file is expanded again within a bounded size. Native message IDs and deterministic record keys deduplicate historical imports, hook capture, queue replay and rotations. SQLite commits the cursor and activity together. If the primary write fails, normalized activity can enter the existing independent spool and be replayed by reconciliation or a subsequent hook.

Completeness tracks the observed start, reconstructed history, incomplete trailing data, truncation, missing sources, and pending intake. The collector preserves selected conversational text with existing credential redaction, timestamps, native message IDs and safe workspace-relative file references. Tool results, raw command payloads, reasoning, environment blocks and transcript copies are excluded. Antigravity transcripts sometimes omit response text entirely. Claude file references indicate a requested edit, since the records used here do not prove the edit succeeded.

Use `activity delete-context <conversation-id> --root /path/to/checkout --confirm-human` to permanently remove Agent Center's preserved conversation content. Include `--feature <feature-id>` when viewing feature-scoped context. A tombstone for an external conversation prevents normalized content from returning through a change of feature scope, a native reimport, or spool replay in the same project. The provider's original files are left intact. Use provider controls to delete those separately. `activity prune` continues to govern redundant runtime details under the shared retention policy.

## Add an adapter

1. Implement and register an `ExternalActivityAdapter` under `src/core/activity/externalActivity/adapters`. Use stable integration, harness, session and message IDs. Keep provider, model and client labels separate.
2. For raw or compressed JSONL, declare a trusted discovery root, path selector, depth, and native record parser. The append-only reader manages offsets, partial tails and rotation.
3. For a structured or database-backed source, implement `NativeHistorySource`. Expose session identity before reading payloads, then return normalized records in pages with a source-owned opaque cursor. Give the source its own ID and version. The shared collector applies checkout authorization, normalization, deduplication, checkpoint commits, durable recovery and tombstones. DeepSeek is the shipped SQLite example. The interface leaves room for structured sessions without adding a remote streaming service.
4. Declare a hook only for supported native lifecycle events. Translate the payload to a bounded delivery and provide a neutral provider response. An event without workspace evidence needs the existing binding path. Add separate runtime evidence for CLI and IDE clients.

## Verification

The macOS test used a real user LaunchAgent, an isolated Agent Center profile, two enabled providers, and disposable repositories. The test profile had no Electron instance or project server. Run-at-load imported both providers' fixtures with historical provenance. The load-time run finished after repair. A new fixture was then collected on the next interval, after about 122 seconds. Repeated installation used one launchd label. Revoked and disabled sources were skipped. A deliberately broken database path produced a nonzero exit and a diagnostic. The probe then unloaded the job and removed its plist.

A local benchmark ran the same unchanged Codex rollout against the source CLI and compiled hook on macOS with Node 26.13.1. Median elapsed time across nine isolated runs was **649 ms for the source CLI and 81 ms for the compiled hook**. The median wall time of six four-process batches was **611 ms and 89 ms**, respectively. Fresh Node alone took 25 ms and Node with tsx alone took 94 ms. The compiled process with no supported delivery took 52 ms, which includes its imports, the adapter registry and stdin processing. An enabled configuration reaching Git validation but failing authorization took 68 ms. Two Git subprocesses measured 21 ms independently. The remaining difference includes storage initialization, checkpoint lookup and the unchanged-file check. The hook reads the source path supplied by the provider. Polling now shares the file inventory across projects within a run. These measurements overlap and should be read as comparisons rather than additive timings.

The terminal failure was previously reproduced on an unchanged base. The old test waited for Screen’s launcher before terminating the parent process group. The test now waits for a readiness signal from inside Screen, confirms parent termination, and then releases the surviving shell to write its proof. The assertion on the payload is unchanged.

### Finish authenticated verification

1. Use a disposable Git checkout and a dedicated Agent Center profile. Start Codex and Claude with dedicated `CODEX_HOME` or `CLAUDE_CONFIG_DIR` values. For editor testing, launch a separate VS Code user-data directory, open the disposable checkout, and sign in to each extension in that profile. Use an isolated Antigravity or DeepSeek profile or OS account for their authenticated tests.
2. Enable and authorize only the disposable checkout. Install the supported hooks in that profile and review Codex’s hooks in the provider UI. Submit a unique test prompt, wait for the answer, and exit the session. For Claude, also exercise compaction if you are verifying `PreCompact`. For DeepSeek native history, use the published 0.2.3-alpha.3 backend with its profile overlay.
3. Before manual reconciliation, run `activity events --root <checkout> --json` and `activity context <conversation-id> --root <checkout> --json`. Check the client and workspace identities, marker text, response and live provenance. Run reconciliation separately, check historical provenance and verify the marker was not duplicated. For Antigravity history that lacks workspace evidence, bind the exact native session ID after confirming it belongs to the checkout.

The same background poll can collect [Git activity](./git-activity.md) through the separate Git workspace policy. The JSON poll report includes a `git` field when Git activity is available.
