# T-01 review: Create and run from a host snapshot

Reviewer: claude-review (self-review under the human's standing authorization; same model as the implementer, claude-opus-5-5).
Plan: v1-852dc7c61a91af78. Revision reviewed: 3439b92e13c0b2b1170b75b7bbce2ba170758164.

## Scope

The claim was re-taken after the plan revision while T-01's files already existed, so Agent Center recorded them as pre-claim changes and its scope check reported 0 files. The full T-01 change is commit 3439b92 (diff e0ba4ad..3439b92):
desktop/hostSnapshot/hostSnapshot.ts, desktop/start.ts, package.json, tests/hostSnapshot.test.ts. All four are T-01 writable files; nothing else changed.

## Acceptance criteria

- AC-01: start.ts runs Electron from the current snapshot (cwd = snapshot) without the esbuild watcher, so checkout edits cannot restart or reload it; desktop/main.ts derives home from its own location, so project servers and supervisors run from the snapshot. `--source` keeps live mode. Test: "the host runs from a pinned snapshot that working-checkout edits do not change". Manual: a real snapshot of this repo built in 4.4 s (copy-on-write node_modules) and its Vite server answered /api/features.
- AC-04 (T-01 part): update keeps exactly one previous snapshot and removes older ones and their worktrees; rollback swaps current and previous; update refuses when busy() reports a reason; a failed install leaves no snapshot or worktree. The title bar and IPC parts belong to T-04 and T-06.

## Findings

- info: dependencies are reused when the candidate's package-lock.json matches; a checkout whose node_modules is stale relative to its own lock file would be cloned as-is. Accepted: the host already runs on that checkout's node_modules today.
- info: tests/workspaceTerminal.test.ts "persistent terminal process survives..." failed once in the full run and passed alone; it is a known flaky test unrelated to this change.

## Reopened review (after T-04)

Fixes in commit range since the second claim: desktop/hostSnapshot/hostSnapshot.ts, desktop/start.ts, tests/hostSnapshot.test.ts.

- Both desktop builds now mark esbuild external. desktop/main.ts bundles the snapshot module, which loads esbuild lazily; inlining esbuild broke its binary lookup (esbuild warned "require.resolve" during the T-04 preview run). A test builds a desktop entry that imports esbuild and checks it stays external; a direct bundle of desktop/main.ts now builds without the warning.
- In source mode, an exit with code 75 (host update or rollback) disposes the watcher and continues in snapshot mode instead of exiting, so the first update from a source-mode host switches it to the snapshot.
- Full suite 616/616 and typecheck pass (test.log, typecheck.log replaced with this run).
