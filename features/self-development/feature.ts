import { defineFeature } from '@agent-center/schemas/define'

export default defineFeature({
  id: 'self-development',
  title: 'Develop Agent Center inside Agent Center',
  status: 'draft',
  description:
    'Open the Agent Center repository as a project and let agents change it while the app you are using stays stable.',
  discovery: {
    problem:
      'The desktop app runs straight from the Agent Center checkout, so agents working on Agent Center change the code the user is running: desktop edits restart the whole app, source edits reload every window mid-chat, and a broken change can take down the tool needed to fix it.',
    targetUsers: ['Agent Center maintainers', 'Developers of Electron apps in Agent Center'],
    userNeeds: [
      {
        id: 'UN-01',
        description:
          'Plan, implement, and verify Agent Center features with Agent Center agents without the running app changing under me.',
        role: 'Agent Center maintainer',
      },
      {
        id: 'UN-02',
        description:
          'Try an agent’s changes to an Electron app, including Agent Center itself, in a live preview inside its workspace before merging, without risking my real projects, settings, or provider accounts.',
        role: 'Agent Center maintainer',
      },
      {
        id: 'UN-03',
        description:
          'Choose when merged Agent Center changes reach the app I use, and go back if an update is broken.',
        role: 'Agent Center maintainer',
      },
    ],
    desiredOutcome:
      'The Agent Center repository is listed on the Projects screen and opens as an ordinary project workspace. The host app runs from a pinned snapshot of local main, agents work in worktrees, an Electron Preview panel in the workspace shows a live, interactive preview of the workspace’s Electron app with its own data, and the user updates the host after a merge when no agent is running. The Electron Preview panel works for any imported Electron project.',
    evidence: [
      {
        id: 'EV-01',
        description:
          'desktop/start.ts watches desktop/main.ts and desktop/preload.ts with esbuild and restarts Electron on every rebuild.',
        source: 'Repository inspection: desktop/start.ts',
        type: 'observation',
      },
      {
        id: 'EV-02',
        description:
          'desktop/main.ts resolves home to the checkout it runs from and starts every project server with Vite from that home, so source edits hot-reload all open project windows.',
        source: 'Repository inspection: desktop/main.ts',
        type: 'observation',
      },
      {
        id: 'EV-03',
        description:
          'Agent runtime supervisors are detached processes started from the host checkout; they now recycle when idle if their code or settings environment changed.',
        source: 'Repository inspection: src/server/agents/runtimeRecovery/supervisor.ts',
        type: 'observation',
      },
      {
        id: 'EV-05',
        description:
          'The desktop host treats the project whose path equals its own folder as the Projects screen, so the Agent Center repository cannot also be opened as a project while the host runs from it.',
        source: 'Repository inspection: desktop/main.ts project === home checks',
        type: 'observation',
      },
      {
        id: 'EV-06',
        description:
          'A real snapshot of this repository was created in 4.4 seconds with a copy-on-write node_modules clone, and its Vite server served the feature API.',
        source: 'Manual check during T-01',
        type: 'observation',
      },
      {
        id: 'EV-04',
        description:
          'The repository has no agent-center.config.ts, so agents for this project share the main checkout instead of worktrees.',
        source: 'Repository inspection: project root',
        type: 'observation',
      },
    ],
    assumptions: [
      {
        id: 'AS-01',
        description:
          'A detached git worktree of local main with its own node_modules is enough to run the host app; no packaged build is required.',
        status: 'unvalidated',
        impact: 'critical',
        validationPlan:
          'Create the snapshot, start the desktop app from it, and open a project and a setup chat.',
      },
      {
        id: 'AS-02',
        description:
          'An Electron app started with remote debugging can be mirrored into a panel through the Chrome DevTools Protocol screencast, with mouse and keyboard input sent back, at a usable frame rate.',
        status: 'unvalidated',
        impact: 'critical',
        validationPlan:
          'Start Agent Center and a sample Electron app with remote debugging, mirror each into the panel, and click and type in them.',
      },
    ],
    openQuestions: [
      {
        id: 'Q-01',
        question:
          'Should an Electron preview reuse the host snapshot’s node_modules when the worktree’s package-lock.json is unchanged, or always run npm ci in the worktree?',
        status: 'resolved',
        blocking: false,
        answer:
          'Link the host snapshot’s node_modules when the worktree’s package-lock.json matches it; run npm ci in the worktree only when it differs.',
        resolvedBy: 'jeremytenjo',
        resolvedAt: '2026-11-25T23:58:41.000Z',
      },
      {
        id: 'Q-02',
        question:
          'How many earlier host snapshots should be kept for rollback?',
        status: 'resolved',
        blocking: false,
        answer: 'Keep only the previous snapshot for rollback.',
        resolvedBy: 'jeremytenjo',
        resolvedAt: '2026-11-25T23:58:41.000Z',
      },
    ],
    constraints: [
      'Never let an agent write to the host snapshot; agents change only their worktrees.',
      'Do not update or restart the host while an agent is running; refuse with the reason.',
      'Keep an Electron preview’s user data, settings, provider accounts, and supervisors separate from the host’s.',
      'Keep repository access server-side and inside the configured root.',
    ],
    nonGoals: [
      'Publishing signed or notarized release builds.',
      'Automatic host updates without the user choosing them.',
      'Showing native menus, dialogs, or tray icons inside the panel; the Show Window action covers them.',
      'Previewing Electron apps that are not npm projects.',
    ],
    successMetrics: [
      {
        id: 'SM-01',
        name: 'Host stability',
        description:
          'Agent edits to the Agent Center repository never restart or reload the host app.',
        type: 'quality',
        measurement: 'Automated tests plus a manual run where an agent edits desktop/ and src/.',
      },
      {
        id: 'SM-02',
        name: 'Isolated preview',
        description:
          'The Electron Preview panel runs a workspace’s Electron app without reading or writing the host’s user data.',
        type: 'quality',
        measurement: 'Automated tests of the preview launch arguments, data folders, and mirror protocol.',
      },
    ],
  },
  requirements: [
    {
      id: 'REQ-01',
      title: 'Stable host snapshot',
      description:
        'Run the host app from a pinned snapshot of local main, stored outside the working checkout with its own dependencies, so edits to the checkout do not change the running app.',
      priority: 'must',
      userNeedIds: ['UN-01'],
    },
    {
      id: 'REQ-02',
      title: 'Agent Center as a project',
      description:
        'List the Agent Center repository the host snapshot comes from on the Projects screen and open it as an ordinary project workspace whose agents run in worktrees. The Projects screen is tracked by state, not by comparing a project path with the host folder.',
      priority: 'must',
      userNeedIds: ['UN-01'],
    },
    {
      id: 'REQ-03',
      title: 'Electron Preview panel',
      description:
        'For any project whose package.json depends on electron, add an Electron Preview workspace panel that starts the app from the active workspace’s checkout with its own user data folder and remote debugging, mirrors its window live with mouse and keyboard input, offers Start, Stop, Restart, and Show Window, shows its output, and stops the app when the workspace closes or the host quits.',
      priority: 'must',
      userNeedIds: ['UN-02'],
    },
    {
      id: 'REQ-04',
      title: 'User-chosen host update',
      description:
        'Show when local main is ahead of the host snapshot, update and restart only when the user chooses and no agent is running, and allow rolling back to the previous snapshot.',
      priority: 'must',
      userNeedIds: ['UN-03'],
    },
  ],
  acceptanceCriteria: [
    {
      id: 'AC-01',
      description:
        'With a snapshot in place, the desktop app and its project servers run from the snapshot, and edits to the working checkout do not restart or reload it.',
      requirementIds: ['REQ-01'],
      verification: {
        type: 'automated',
        method: 'Run the host snapshot tests, then the full suite and typecheck.',
      },
    },
    {
      id: 'AC-02',
      description:
        'The Agent Center repository appears on the Projects screen, opens as a normal project workspace without being mistaken for the Projects screen, and its agents start in worktrees.',
      requirementIds: ['REQ-02'],
      verification: {
        type: 'automated',
        method: 'Run the self-project detection, project listing, and worktree tests.',
      },
    },
    {
      id: 'AC-03',
      description:
        'In an Electron project, the Electron Preview panel starts the workspace’s app with a separate user data folder and remote debugging, shows its window and responds to clicks and typing, reports a clear error when it cannot start, and stops on request, when the workspace closes, and when the host quits. Projects without electron show no panel.',
      requirementIds: ['REQ-03'],
      verification: {
        type: 'automated',
        method: 'Run the Electron app detection, preview launch, mirror protocol, and panel tests.',
      },
    },
    {
      id: 'AC-04',
      description:
        'The title bar shows an available update when local main is ahead of the snapshot; updating is refused while an agent runs, restarts the host on success, and rollback restores the previous snapshot.',
      requirementIds: ['REQ-04'],
      verification: {
        type: 'automated',
        method: 'Run the host snapshot update, refusal, and rollback tests plus the host update UI tests.',
      },
    },
  ],
  screens: [
    {
      id: 'SCR-01',
      title: 'Projects screen',
      description: 'The project list, including the Agent Center repository.',
      route: '/projects',
      states: ['ready'],
    },
    {
      id: 'SCR-02',
      title: 'Project workspace',
      description:
        'A project’s workspace with the Electron Preview panel beside Browser, Terminal, Files, Source Code, NPM Scripts, and Project Settings, and host update controls in the title bar for the Agent Center project.',
      route: '/workspace',
      states: ['stopped', 'starting', 'running', 'error', 'update-available'],
    },
  ],
  flows: [
    {
      id: 'FLOW-01',
      title: 'Build, preview, merge, and update',
      description:
        'Open Agent Center from the Projects screen, let an agent change it in a workspace, try it in the Electron Preview panel, merge, then update the host.',
      screenIds: ['SCR-01', 'SCR-02'],
      steps: [
        { from: 'SCR-01', to: 'SCR-02', label: 'Open the Agent Center project' },
        { from: 'SCR-02', to: 'SCR-02', label: 'Start the Electron preview for a workspace' },
        {
          from: 'SCR-02',
          to: 'SCR-02',
          label: 'Update host and restart',
          condition: 'Local main is ahead of the snapshot and no agent is running',
        },
      ],
    },
  ],
  tasks: [
    {
      id: 'T-01',
      title: 'Create and run from a host snapshot',
      description:
        'Add the snapshot module that creates, updates, and rolls back a detached worktree of local main with its own dependencies, keeping only the previous snapshot, and start the desktop app from it when present.',
      dependsOn: [],
      acceptanceCriteria: ['AC-01', 'AC-04'],
      requirementIds: ['REQ-01', 'REQ-04'],
      screenIds: [],
      rubricCriteria: ['RC-01', 'RC-03'],
      files: [
        { path: 'desktop/hostSnapshot/hostSnapshot.ts', operation: 'create' },
        { path: 'tests/hostSnapshot.test.ts', operation: 'create' },
        { path: 'desktop/start.ts', operation: 'modify' },
        { path: 'package.json', operation: 'modify' },
      ],
      complexity: 'large',
    },
    {
      id: 'T-02',
      title: 'Recognize the Agent Center repository',
      description:
        'Detect the Agent Center repository a host snapshot comes from and whether a project is it, and add the repository’s project config with agent worktrees on.',
      dependsOn: [],
      acceptanceCriteria: ['AC-02'],
      requirementIds: ['REQ-02'],
      screenIds: ['SCR-01'],
      rubricCriteria: ['RC-01'],
      files: [
        { path: 'agent-center.config.ts', operation: 'create' },
        { path: 'src/core/repositories/selfProject/selfProject.ts', operation: 'create' },
        { path: 'tests/selfProject.test.ts', operation: 'create' },
      ],
      complexity: 'small',
    },
    {
      id: 'T-03',
      title: 'Run and mirror an Electron preview',
      description:
        'Detect Electron projects and their start command, start the workspace’s app with its own user data folder and remote debugging, mirror its window through the DevTools Protocol screencast, forward input, and expose start, stop, restart, show window, status, output, and frames through the project server API. It reuses the host snapshot’s node_modules when package-lock.json matches and runs npm ci otherwise.',
      dependsOn: [],
      acceptanceCriteria: ['AC-03'],
      requirementIds: ['REQ-03'],
      screenIds: ['SCR-02'],
      rubricCriteria: ['RC-02'],
      files: [
        { path: 'src/core/repositories/electronApp/electronApp.ts', operation: 'create' },
        { path: 'src/server/electronPreview/electronPreview.ts', operation: 'create' },
        { path: 'tests/electronPreview.test.ts', operation: 'create' },
        { path: 'src/server/agentCenterApi.ts', operation: 'modify' },
      ],
      complexity: 'large',
    },
    {
      id: 'T-04',
      title: 'Wire the snapshot and Agent Center project into the desktop host',
      description:
        'Track the Projects screen by state instead of the host path, list the Agent Center repository on the Projects screen, honor a per-instance user data folder, stop Electron previews on quit, and expose host status, update, and rollback over IPC, refusing updates while an agent runs.',
      dependsOn: ['T-01', 'T-02'],
      acceptanceCriteria: ['AC-02', 'AC-04'],
      requirementIds: ['REQ-02', 'REQ-04'],
      screenIds: ['SCR-01', 'SCR-02'],
      rubricCriteria: ['RC-01', 'RC-03'],
      files: [
        { path: 'desktop/main.ts', operation: 'modify' },
        { path: 'desktop/preload.ts', operation: 'modify' },
        { path: 'src/components/PreviewWorkspace/NativePreview.tsx', operation: 'modify' },
      ],
      complexity: 'medium',
    },
    {
      id: 'T-05',
      title: 'Add the Electron Preview workspace panel',
      description:
        'Add the Electron Preview panel to project workspaces that have an Electron app: the live mirror with input, Start, Stop, Restart, and Show Window, status, and output.',
      dependsOn: ['T-03'],
      acceptanceCriteria: ['AC-03'],
      requirementIds: ['REQ-03'],
      screenIds: ['SCR-02'],
      rubricCriteria: ['RC-02'],
      files: [
        {
          path: 'src/components/ElectronPreview/ElectronPreviewPanel.tsx',
          operation: 'create',
        },
        { path: 'tests/electronPreviewUi.test.ts', operation: 'create' },
        { path: 'src/pages/WorkspacePage/WorkspacePage.tsx', operation: 'modify' },
      ],
      complexity: 'medium',
    },
    {
      id: 'T-06',
      title: 'Add host update controls to the title bar',
      description:
        'On the Agent Center project, show an update indicator with Update and Restart and Roll Back actions, and the reason when an update is refused.',
      dependsOn: ['T-04'],
      acceptanceCriteria: ['AC-04'],
      requirementIds: ['REQ-04'],
      screenIds: ['SCR-02'],
      rubricCriteria: ['RC-03'],
      files: [
        { path: 'src/components/HostUpdateControls/HostUpdateControls.tsx', operation: 'create' },
        { path: 'tests/hostUpdateUi.test.ts', operation: 'create' },
        { path: 'src/components/DesktopTitleBar/DesktopTitleBar.tsx', operation: 'modify' },
      ],
      complexity: 'small',
    },
  ],
  rubrics: [
    {
      id: 'RUB-01',
      title: 'Safe self-development',
      version: 2,
      criteria: [
        {
          id: 'RC-01',
          description: 'The host app never runs code an agent is editing.',
          expectation:
            'The host and its servers run from the snapshot, the Agent Center project is a normal project, and its agents work in worktrees.',
          weight: 2,
          critical: true,
          evidenceRequired: [],
          evaluationIds: ['E-01', 'E-02'],
          requirementIds: ['REQ-01', 'REQ-02'],
        },
        {
          id: 'RC-02',
          description: 'An Electron preview is live, usable, and isolated from the host.',
          expectation:
            'The panel mirrors the app and forwards input; the app uses its own user data folder and stops with its workspace and the host.',
          weight: 1,
          critical: true,
          evidenceRequired: [],
          evaluationIds: ['E-01', 'E-02'],
          requirementIds: ['REQ-03'],
        },
        {
          id: 'RC-03',
          description: 'Host updates are user-chosen and reversible.',
          expectation:
            'Updates happen only on request with no agent running, and rollback restores the previous snapshot.',
          weight: 1,
          critical: true,
          evidenceRequired: [],
          evaluationIds: ['E-01', 'E-02'],
          requirementIds: ['REQ-04'],
        },
      ],
    },
  ],
  evaluations: [
    {
      id: 'E-01',
      title: 'Self-development test suite',
      description:
        'Exercise snapshot creation, update, refusal, and rollback; Agent Center project detection and listing; Electron app detection, preview launch, mirror protocol, and shutdown; and the panel and title bar controls.',
      method: 'automated_test',
      requirements: ['REQ-01', 'REQ-02', 'REQ-03', 'REQ-04'],
      rubricCriteria: ['RC-01', 'RC-02', 'RC-03'],
      taskIds: ['T-01', 'T-02', 'T-03', 'T-04', 'T-05', 'T-06'],
      expectedOutcome: 'New tests, the full suite, and typecheck pass.',
      evidenceRequired: [],
    },
    {
      id: 'E-02',
      title: 'Self-development review',
      description:
        'Review that no path lets the host run working-checkout code, that Electron previews cannot reach host data, and that updates refuse while agents run.',
      method: 'agent_review',
      requirements: ['REQ-01', 'REQ-02', 'REQ-03', 'REQ-04'],
      rubricCriteria: ['RC-01', 'RC-02', 'RC-03'],
      taskIds: ['T-01', 'T-02', 'T-03', 'T-04', 'T-05', 'T-06'],
      expectedOutcome: 'Host stability, preview isolation, and update safety hold.',
      evidenceRequired: [],
    },
  ],
  productionEvaluations: [],
  decisions: [
    {
      id: 'D-01',
      title: 'Run the host from a pinned snapshot',
      context:
        'The host app runs from the checkout agents would edit, so their changes restart or reload it.',
      decision:
        'Run the host from a detached snapshot of local main with its own dependencies, updated only when the user chooses.',
      alternatives: [
        {
          option: 'Worktrees only',
          rationale:
            'Keep running from the checkout and force agent worktrees, so it changes only at merge.',
          tradeoffs: 'Every merge into main still reloads or restarts the running app immediately.',
        },
        {
          option: 'Live from source',
          rationale: 'Keep today’s behavior.',
          tradeoffs: 'Agent edits interrupt the user’s own chats and can break the app mid-task.',
        },
      ],
      rationale:
        'The user picked a stable snapshot so the tool used to fix Agent Center stays working while it changes.',
      tradeoffs: [
        'Disk space for a second checkout and node_modules.',
        'Merged changes reach the host only after an explicit update.',
      ],
      status: 'proposed',
      affectedRequirementIds: ['REQ-01', 'REQ-04'],
      affectedTaskIds: ['T-01', 'T-04', 'T-06'],
    },
    {
      id: 'D-02',
      title: 'Preview Electron apps as a live mirror in a workspace panel',
      context:
        'The user wants an Electron Preview panel in the workspace, for Agent Center and any other Electron project. macOS cannot place another process’s window inside a panel.',
      decision:
        'Start the workspace’s Electron app with remote debugging and its own user data folder, mirror its window into the panel through the DevTools Protocol screencast, and forward mouse and keyboard input. A Show Window action brings up the real window for native menus and dialogs.',
      alternatives: [
        {
          option: 'Panel controls plus its own window',
          rationale: 'Start, stop, and show output in the panel while the app opens beside Agent Center.',
          tradeoffs: 'Exact rendering, but the app is not inside the panel.',
        },
        {
          option: 'Separate dev app from a title bar button',
          rationale: 'The earlier plan: launch Agent Center Dev from the title bar.',
          tradeoffs: 'Only works for Agent Center and is not part of the workspace.',
        },
      ],
      rationale:
        'The user picked the live mirror so the preview lives in the workspace like the Browser panel and works for every Electron project.',
      tradeoffs: [
        'Native menus, dialogs, and tray icons are not mirrored.',
        'Screencast frames add some latency and CPU use.',
      ],
      status: 'proposed',
      affectedRequirementIds: ['REQ-03'],
      affectedTaskIds: ['T-03', 'T-05'],
    },
  ],
  repositoryConstraints: [
    'All repository access stays server-side and within the configured root.',
    'The host snapshot is never a writable file of any task.',
  ],
  approval: {
    requiredReviewers: [],
    notes: 'Review host stability, dev instance isolation, and update safety.',
  },
  metadata: {
    owners: [],
    tags: ['desktop', 'self-hosting'],
  },
})
