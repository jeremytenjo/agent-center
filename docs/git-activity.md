# Git activity and correlation

Git activity collection uses the same workspace authorization settings and background poll as external agent activity. Git collection has its own opt-in policy, so it can run for repositories without an Agent Center feature directory or a configured agent provider.

```bash
npm run ac -- activity external enable git
npm run ac -- activity external authorize git --root /path/to/checkout
npm run ac -- activity git reconcile --root /path/to/checkout --json
npm run ac -- activity git events --root /path/to/checkout --json
```

The `registered` and `trusted` policies use the existing project list and trusted-directory witnesses. For a linked worktree, use `authorize git --root <worktree> --owner <checkout>` to share the owning project’s activity identity. The `--inherit-worktrees` policy applies to Agent Center worktrees whose ownership can be verified. Other linked worktrees can be authorized explicitly. Each authorized checkout’s HEAD is tracked separately. Revocation stops collection under that permission and preserves historical records. An explicitly authorized checkout that moves on the same filesystem keeps its history through its physical witness. Add the new path to the policy for automatic discovery if the registered or trusted scope does not already discover it. A cross-filesystem move can use `activity reassociate <project-id> --root <checkout>`. Select an earlier Git identity with `activity git events --repository-id <id>`, using the `repositories` list returned by the current checkout's JSON response.

`activity external poll` runs the Git collector in the existing background process and reports its results in the JSON `git` field. An installed macOS activity schedule picks up Git activity on the next run of the updated CLI. The existing `activity external command` works with a platform scheduler. Manual reconciliation and later polls recover retained Git metadata after Agent Center closes. Collection uses read-only Git commands, with lazy fetching and text conversion disabled. It installs zero repository hooks and works with local repositories without remote hosting access.

## Evidence and storage

The Development Activity migration adds four SQLite tables for commit objects, Git observations, feature evidence, and session links. Commits are keyed by project ID, physical Git common-directory identity, and full object ID. SHA-1 and SHA-256 repositories are supported. Linked checkouts with the same authorized owner share the commit index. Independent clones have separate identities even when their origins and commit objects match.

The collector records exact reflog transitions with checkout or ref identity, old and new object IDs, recorded time, and a recognized operation where the reflog supports one. Git ref and worktree snapshots supply fallback observations for branch creation, branch updates and deletions, HEAD changes, worktree membership, and tags. Their timestamp is the collection time. An initial branch or worktree observation establishes presence at that time. A merge or fast-forward requires specific reflog evidence or a durable Agent Center merge record. Rebase, cherry-pick, and revert observations retain their source and recorded operation. Standard squash, cherry-pick, and revert commit-message references are returned as declarations. Those references carry the confidence of a commit message.

Agent Center merge reviews contribute the reviewed task revisions, approved plan and revision key, actor, time, and target branch. Managed fast-forward merges also preserve the previous target revision and the verified outcome from the existing merge gate. A review that recognizes a previously integrated revision retains the review and approval records separately from the earlier Git operation. Ref updates under `refs/remotes/` describe local remote-tracking refs. Remote integration, release, and deployment require provider evidence. The shared contract has a place for these provider records.

Feature state contributes historical plan, section, rubric and decision approvals, task claims and verification revisions, evaluation references, feature-agent ownership, and archival events. The same durable activity intake preserves new feature and review evidence through temporary primary database failures. Feature files, existing approval gates, and archived state remain authoritative. Git and SQLite changes are independent of the approval and verification operations.

The incremental checkpoint stores observed refs, authorized HEADs, reflog cursors, shallow boundaries, and pending ancestry. A poll reads the changed part of a retained file-backed reflog, walks new or pending commit ancestry in bounded pages, and commits evidence and its checkpoint in one transaction. A concurrent poll can retry after a checkpoint conflict. Old revisions stay indexed after branch deletions and rewrites. Range and reachability queries consult current Git objects directly. The index stores commit metadata and changed paths. Source files and diffs are read from Git on demand.

## Correlation and retrieval

A commit can name several contributors with repeated `Agent-Center-Session` trailers. Use an activity session ID, an unambiguous conversation ID, `codex:<native-session-id>`, or `claude-code:<native-session-id>`. An exact trailer is explicit evidence of a declared link. An evaluation that names both a session and its revision is observed review evidence. A matching commit operation, owned branch, and scoped task claim or overlapping changed paths can support strong inference. A shared checkout observation with overlapping files can produce a suggestion. Ambiguous or uncovered cases stay unresolved. These relationships concern contributions and review rather than exclusive authorship. Standalone conversation file evidence is stored as path fingerprints for matching.

```bash
npm run ac -- activity git events --conversation <id> --include-context --json
npm run ac -- activity git events --feature <id> --implementation-only --json
npm run ac -- activity git events --ref refs/heads/main --since 2026-12-01 --json
npm run ac -- activity git suggestions --json
npm run ac -- activity git confirm --revision <oid> --session <id>
npm run ac -- activity git reject --revision <oid> --session <id> --replacement-session <id>
npm run ac -- activity git range <from-oid> <to-oid> --json
npm run ac -- activity git reachability --revision <oid> --json
```

Confirmation and rejection persist across reconciliation. A correction rejects the original link and confirms a replacement in one transaction. Permanent conversation deletion removes its links and blocks reconstruction. The core retrieval functions return source references, correlation confidence, and coverage alongside Git and feature evidence.

The classifier recognizes project-level and feature-level `content/`, `posts/`, `changelogs/`, `development-context/`, and root-level `CHANGELOG` files at those scopes. Media under those paths inherits the classification. Project and feature `.agent-center/` paths are operational. The implementation-only view includes implementation and mixed commits. Empty commits and commits with incomplete changed-path data stay outside that view.

## Measured performance

The benchmark uses local synthetic repositories with 100 changing file paths, 10 branch refs per repository, and a shared private SQLite database. Run it with `node --import tsx scripts/benchmarkGitActivity/benchmarkGitActivity.ts`. The measurements below are one run on macOS arm64 with Node 26.13.1 and Git 2.54.0. They measure the collector directly with warm local filesystem caches, alongside a separate correlation measurement.

| Scenario                                       | Measurement |
| ---------------------------------------------- | ----------: |
| First import, 750 commits in three pages       |   280.77 ms |
| Unchanged poll, average of three               |    11.30 ms |
| One new commit                                 |    66.46 ms |
| Correlation after one explicit session trailer |    13.54 ms |
| Rewritten branch tip                           |    49.09 ms |
| Three concurrent 400-commit repositories       |   190.59 ms |
| SQLite growth for the first 750 commits        |     664 KiB |
| Total growth for 1,952 indexed commits         |    1.70 MiB |

## Coverage limits

File-backed reflog recovery reads up to the latest 256 KiB per log on an initial poll or after a gap. Expired reflogs, transient branches or worktrees that vanish between polls, metadata-only ref writes, and ordinary squash commits without recorded source evidence can leave an incomplete operation history. Ref snapshots still reflect supported ref storage backends, including repositories without readable file-backed reflogs. Git object history is paged, and large ref sets, expensive topology walks, or large commit metadata can hit subprocess limits. Missing or shallow objects surface as incomplete coverage. The collector never fetches missing history.

Late explicit trailers can be reconsidered when sessions arrive. Late heuristic evidence is reconsidered in the latest 250 commits, and the heuristic session window is eight hours before a commit operation. Coarse provider records, simultaneous sessions filling the same worktree, and patch similarity can leave links unresolved. The benchmark has synthetic repositories and does not establish throughput for large production monorepos.
