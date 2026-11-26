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
    targetUsers: ['Agent Center maintainers'],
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
          'Try an agent’s Agent Center changes in a real desktop app before merging, without risking my real projects, settings, or provider accounts.',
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
      'The Agent Center repository is an ordinary project in Agent Center. The host app runs from a pinned snapshot of local main, agents work in worktrees, a separate dev app previews a worktree with its own settings, and the user updates the host after a merge when no agent is running.',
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
          'Electron accepts a per-instance user data folder, so a dev app can run beside the host app without sharing projects, settings, or provider accounts.',
        status: 'unvalidated',
        impact: 'critical',
        validationPlan:
          'Launch a dev instance with its own user data folder while the host is open and confirm both keep separate projects and settings.',
      },
    ],
    openQuestions: [
      {
        id: 'Q-01',
        question:
          'Should a dev app instance reuse the host snapshot’s node_modules when the worktree’s package-lock.json is unchanged, or always run npm ci in the worktree?',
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
      'Keep a dev app instance’s projects, settings, provider accounts, and supervisors separate from the host’s.',
      'Keep repository access server-side and inside the configured root.',
    ],
    nonGoals: [
      'Publishing signed or notarized release builds.',
      'Automatic host updates without the user choosing them.',
      'Running a dev app instance on another machine.',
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
          'A dev app instance runs a worktree’s code without reading or writing the host’s user data.',
        type: 'quality',
        measurement: 'Automated tests of the instance launch arguments and data folders.',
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
        'Recognize when the open project is the Agent Center repository the host was built from, and run its agents in worktrees.',
      priority: 'must',
      userNeedIds: ['UN-01'],
    },
    {
      id: 'REQ-03',
      title: 'Dev app instance',
      description:
        'Open a separate Agent Center Dev desktop app from a workspace’s checkout, with its own user data folder, and stop it when asked or when the host quits.',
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
        'Opening the Agent Center repository marks it as the host’s own project, and its agents start in worktrees.',
      requirementIds: ['REQ-02'],
      verification: {
        type: 'automated',
        method: 'Run the self-project detection and worktree tests.',
      },
    },
    {
      id: 'AC-03',
      description:
        'Opening a dev app starts Electron from the chosen checkout with a separate user data folder, reports a clear error when it cannot start, and stops it on request and when the host quits.',
      requirementIds: ['REQ-03'],
      verification: {
        type: 'automated',
        method: 'Run the dev instance tests covering launch arguments, data folders, failure, and shutdown.',
      },
    },
    {
      id: 'AC-04',
      description:
        'The title bar shows an available update when local main is ahead of the snapshot; updating is refused while an agent runs, restarts the host on success, and rollback restores the previous snapshot.',
      requirementIds: ['REQ-04'],
      verification: {
        type: 'automated',
        method: 'Run the host snapshot update, refusal, and rollback tests plus the self-development UI tests.',
      },
    },
  ],
  screens: [
    {
      id: 'SCR-01',
      title: 'Agent Center project',
      description:
        'The Agent Center repository open as a project, with title bar controls for the dev app and host updates.',
      route: '/',
      states: ['ready', 'update-available', 'updating', 'error'],
    },
    {
      id: 'SCR-02',
      title: 'Agent Center Dev app',
      description: 'A separate desktop window running a workspace’s checkout with its own data.',
      route: '/projects',
      states: ['starting', 'ready', 'error'],
    },
  ],
  flows: [
    {
      id: 'FLOW-01',
      title: 'Build, preview, merge, and update',
      description:
        'An agent changes Agent Center in a worktree, the user previews it in a dev app, merges it, then updates the host.',
      screenIds: ['SCR-01', 'SCR-02'],
      steps: [
        { from: 'SCR-01', to: 'SCR-02', label: 'Open dev app from a workspace' },
        { from: 'SCR-02', to: 'SCR-01', label: 'Close dev app after review' },
        {
          from: 'SCR-01',
          to: 'SCR-01',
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
      title: 'Treat the Agent Center repository as a project',
      description:
        'Detect when a project is the host’s own repository, expose it to the UI, and add the repository’s project config with agent worktrees on.',
      dependsOn: [],
      acceptanceCriteria: ['AC-02'],
      requirementIds: ['REQ-02'],
      screenIds: ['SCR-01'],
      rubricCriteria: ['RC-01'],
      files: [
        { path: 'agent-center.config.ts', operation: 'create' },
        { path: 'src/core/repositories/selfProject/selfProject.ts', operation: 'create' },
        { path: 'tests/selfProject.test.ts', operation: 'create' },
        { path: 'src/server/agentCenterApi.ts', operation: 'modify' },
      ],
      complexity: 'medium',
    },
    {
      id: 'T-03',
      title: 'Launch an isolated dev app instance',
      description:
        'Add the module that starts, tracks, and stops an Electron dev app from a checkout with its own user data folder. It links the host snapshot’s node_modules when package-lock.json matches and runs npm ci otherwise.',
      dependsOn: [],
      acceptanceCriteria: ['AC-03'],
      requirementIds: ['REQ-03'],
      screenIds: ['SCR-02'],
      rubricCriteria: ['RC-02'],
      files: [
        { path: 'desktop/devInstance/devInstance.ts', operation: 'create' },
        { path: 'tests/devInstance.test.ts', operation: 'create' },
      ],
      complexity: 'medium',
    },
    {
      id: 'T-04',
      title: 'Wire snapshot and dev app into the desktop host',
      description:
        'Honor a per-instance user data folder at startup, and expose open dev app, update host, and rollback over IPC, refusing updates while an agent runs.',
      dependsOn: ['T-01', 'T-03'],
      acceptanceCriteria: ['AC-03', 'AC-04'],
      requirementIds: ['REQ-03', 'REQ-04'],
      screenIds: ['SCR-01', 'SCR-02'],
      rubricCriteria: ['RC-02', 'RC-03'],
      files: [
        { path: 'desktop/main.ts', operation: 'modify' },
        { path: 'desktop/preload.ts', operation: 'modify' },
        { path: 'src/components/PreviewWorkspace/NativePreview.tsx', operation: 'modify' },
      ],
      complexity: 'medium',
    },
    {
      id: 'T-05',
      title: 'Add self-development controls to the title bar',
      description:
        'On the Agent Center project, show Open Dev App for the active workspace and an update indicator with Update and Restart and Roll Back actions.',
      dependsOn: ['T-02', 'T-04'],
      acceptanceCriteria: ['AC-02', 'AC-03', 'AC-04'],
      requirementIds: ['REQ-02', 'REQ-03', 'REQ-04'],
      screenIds: ['SCR-01'],
      rubricCriteria: ['RC-03'],
      files: [
        {
          path: 'src/components/SelfDevelopmentControls/SelfDevelopmentControls.tsx',
          operation: 'create',
        },
        { path: 'tests/selfDevelopmentUi.test.ts', operation: 'create' },
        { path: 'src/components/DesktopTitleBar/DesktopTitleBar.tsx', operation: 'modify' },
      ],
      complexity: 'small',
    },
  ],
  rubrics: [
    {
      id: 'RUB-01',
      title: 'Safe self-development',
      version: 1,
      criteria: [
        {
          id: 'RC-01',
          description: 'The host app never runs code an agent is editing.',
          expectation:
            'The host and its servers run from the snapshot, and Agent Center project agents work in worktrees.',
          weight: 2,
          critical: true,
          evidenceRequired: [],
          evaluationIds: ['E-01', 'E-02'],
          requirementIds: ['REQ-01', 'REQ-02'],
        },
        {
          id: 'RC-02',
          description: 'A dev app instance is isolated from the host.',
          expectation:
            'It uses its own user data folder, settings, provider accounts, and supervisors, and stops with the host.',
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
        'Exercise snapshot creation, update, refusal, and rollback; self-project detection; dev app launch and shutdown; and the title bar controls.',
      method: 'automated_test',
      requirements: ['REQ-01', 'REQ-02', 'REQ-03', 'REQ-04'],
      rubricCriteria: ['RC-01', 'RC-02', 'RC-03'],
      taskIds: ['T-01', 'T-02', 'T-03', 'T-04', 'T-05'],
      expectedOutcome: 'New tests, the full suite, and typecheck pass.',
      evidenceRequired: [],
    },
    {
      id: 'E-02',
      title: 'Self-development review',
      description:
        'Review that no path lets the host run working-checkout code, that dev instances cannot reach host data, and that updates refuse while agents run.',
      method: 'agent_review',
      requirements: ['REQ-01', 'REQ-02', 'REQ-03', 'REQ-04'],
      rubricCriteria: ['RC-01', 'RC-02', 'RC-03'],
      taskIds: ['T-01', 'T-02', 'T-03', 'T-04', 'T-05'],
      expectedOutcome: 'Host stability, instance isolation, and update safety hold.',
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
      affectedTaskIds: ['T-01', 'T-04', 'T-05'],
    },
    {
      id: 'D-02',
      title: 'Preview changes in a separate dev app',
      context:
        'Agent Center changes include desktop-only behavior that a web preview cannot run.',
      decision:
        'Preview a workspace by launching a separate Agent Center Dev desktop app from its checkout with its own user data folder.',
      alternatives: [
        {
          option: 'Web UI in the preview pane',
          rationale: 'Run the worktree’s Vite server against a sample project.',
          tradeoffs: 'Projects, Finder, and settings roots need the desktop host and would not work.',
        },
        {
          option: 'Both',
          rationale: 'Web preview by default, with a button for a full dev app.',
          tradeoffs: 'Two preview paths to build and keep working.',
        },
      ],
      rationale:
        'The user picked a full dev app so desktop behavior can be checked before merge without touching real data.',
      tradeoffs: ['A second Electron process per preview.'],
      status: 'proposed',
      affectedRequirementIds: ['REQ-03'],
      affectedTaskIds: ['T-03', 'T-04', 'T-05'],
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
