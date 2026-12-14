<div align="center">
  <img src="./public/agent-center-logo.png" alt="Agent Center logo" width="80" height="80" />
  <h1>Agent Center</h1>
  <p>Beyond the harness. Plan, approve, and verify what your coding agents build.</p>
  <p>
    <a href="#install">Install</a> ·
    <a href="./docs/usage.md">Usage</a> ·
    <a href="./docs/configuration.md">Configuration</a> ·
    <a href="./docs/agent-center-reference.md">Reference</a>
  </p>
</div>

Agent Center is a local desktop app for running coding agents against your Git projects. You plan a feature, approve the plan, and agents implement and verify it in their own worktrees. Feature definitions and runtime state stay in your project, not in Agent Center.

## What you get

- **Plans agents can follow.** Features, requirements, tasks, rubrics, evaluations, and decisions are typed definitions in your repo, validated statically and never executed.
- **Approvals you control.** Plan, rubric, decision, and section sign-offs are human actions, and any plan change invalidates the previous approval.
- **Verification before merge.** Tasks are checked against their planned files and required evaluations before their revisions merge into `main`.
- **One worktree per agent.** Feature and general agents work in separate Git worktrees, so their changes stay isolated until merge.
- **Live previews.** Start an agent's dev server and see it in a built-in browser view, with the inspector wired in.
- **A built-in assistant.** Every project has an Agent Center Assistant that handles setup, configuration questions, and troubleshooting.
- **Terminal and menu bar.** Split terminals in the workspace, plus a menu-bar icon for your projects and their preview servers.

## Install

Agent Center runs from source. You need Git, Node.js, and npm.

```sh
git clone https://github.com/jeremytenjo/agent-center.git
cd agent-center
npm install
npm run desktop
```

Then sign in to an agent provider, for example `claude auth login` for Claude Code. The Project setup conversation walks you through the rest.

A project created by an older build that used the Feature Manager names needs a one-time migration:

```sh
npm run migrate:agent-center -- --root <project-path>
```

## Documentation

- [Using Agent Center](./docs/usage.md): projects, the agents rail, terminals, and previews
- [Project configuration](./docs/configuration.md): `agent-center.config.ts` and the `@agent-center/schemas/define` contract
- [External agent integrations](./docs/external-agent-integrations.md) covers local activity capture, historical imports, and provider compatibility.
- [Git activity and correlation](./docs/git-activity.md) covers workspace authorization, evidence, and Git queries.
- [Development knowledge](./docs/usage.md#development-knowledge) covers context, extraction, retrieval, and repository snapshots.
- [Agent handoffs](./docs/agent-handoffs.md) covers the built-in Manager type, initiative authorization, and the handoff records. Automatic delegation is not available yet.
- [Feature-model reference](./docs/agent-center-reference.md): features, tasks, rubrics, evaluations, and decisions

## Development

| Command                                   | What it does                                        |
| ----------------------------------------- | --------------------------------------------------- |
| `npm run desktop`                         | Start Agent Center (a snapshot of main)             |
| `npm run desktop:dev`                     | Start Agent Center Preview, live from this checkout |
| `npm run promote`                         | Update Agent Center to local main in the background |
| `npm run typecheck`                       | Check types                                         |
| `npm test`                                | Run the integration tests                           |
| `npm run build`                           | Build the React UI                                  |
| `npm run lint` / `npm run lint:fix`       | Check with Oxlint, or apply its safe fixes          |
| `npm run format:check` / `npm run format` | Check or write formatting with Oxfmt                |

See [Agent Center builds](./docs/builds.md) for how the two builds share your data and how promoting works.

The formatter skips `features/` so a repository-wide format never rewrites authored feature plans. Read [AGENTS.md](./AGENTS.md) and [CODING_PRACTICES.md](./CODING_PRACTICES.md) before changing the code.

## License

MIT. See [LICENSE](LICENSE).
