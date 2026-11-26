# T-02 review: Recognize the Agent Center repository

Reviewer: claude-review (self-review under the human's standing authorization; same model as the implementer).

Diff: agent-center.config.ts, src/core/repositories/selfProject/selfProject.ts, tests/selfProject.test.ts — all T-02 writable files.

- AC-02 (T-02 part): `findAgentCenterRepository` resolves the main checkout from a host snapshot (a linked worktree) and from the checkout itself, and returns null for other repositories and missing folders. `isHostRepository` compares git common directories, so a snapshot and its source repo match while other projects do not. The repository config turns on agent worktrees and parses with no diagnostics. Listing the repo on the Projects screen and the Projects-screen state belong to T-04.
- The core module uses only Node APIs (no React or Vite).
- Full suite (609/609) and typecheck pass with the new config in place.

No findings.
