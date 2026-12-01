import { defineFeature } from '@agent-center/schemas/define'

export default defineFeature({
  id: 'project-setup-onboarding',
  title: 'In-thread project onboarding',
  description:
    'Connect an AI provider inside Project setup and continue directly to the next project action.',
  discovery: {
    problem:
      'New users are sent to General settings to connect an AI provider and must find their way back to Project setup.',
    targetUsers: ['People setting up an Agent Center project'],
    userNeeds: [
      {
        id: 'UN-01',
        description:
          'Connect a usable provider and see how to continue without leaving Project setup.',
      },
    ],
    desiredOutcome:
      'The user can connect a provider and start the next project action from the same conversation.',
    evidence: [
      {
        id: 'EV-01',
        description:
          'The current setup message links to General settings and tells the user to return and send a message.',
        source:
          'Repository inspection of src/lib/projectSetup/providerSetupSteps.ts and the setup conversation',
        type: 'observation',
      },
    ],
    constraints: [
      'Reuse the existing Vite API, account choosers, local credentials, and project setup checks.',
    ],
    nonGoals: ['Add providers or redesign project configuration defaults.'],
    successMetrics: [
      {
        id: 'SM-01',
        name: 'In-thread continuation',
        description:
          'A user goes from connecting a provider to the next available setup action in the same thread.',
        type: 'quality',
        measurement:
          'Exercise unconnected, canceled, failed, and connected states in pre-release checks.',
      },
    ],
  },
  requirements: [
    {
      id: 'REQ-01',
      title: 'Direct provider connection',
      description:
        'Offer Claude sign-in, OpenAI sign-in, and DeepSeek API key in Project setup, prioritizing an available signed-in account. Keep the choices recoverable on cancel or failure.',
      userNeedIds: ['UN-01'],
    },
    {
      id: 'REQ-02',
      title: 'Automatic handoff',
      description:
        'When the provider is ready, confirm it in the setup thread and surface the next project setup action or a general-purpose Task chat when the project is ready.',
      userNeedIds: ['UN-01'],
    },
  ],
  acceptanceCriteria: [
    {
      id: 'AC-01',
      description:
        'Project setup exposes the three supported provider choices and opens each matching dialog directly. A reusable login takes priority when detected. Cancel and failure allow retry.',
      requirementIds: ['REQ-01'],
      verification: {
        type: 'automated',
        method:
          'Exercise the setup UI with controlled readiness and account responses and cover action presentation in regression tests.',
      },
    },
    {
      id: 'AC-02',
      description:
        'After successful connection, the setup conversation can use the connected model and exposes the next existing project setup action or Start chatting, which opens a new Task conversation without sending a message. Reload uses current project readiness.',
      requirementIds: ['REQ-02'],
      verification: {
        type: 'automated',
        method:
          'Exercise the ready transition and reload with controlled responses and run the setup and conversation regressions.',
      },
    },
  ],
  screens: [
    {
      id: 'SCR-01',
      title: 'Project setup conversation',
      description: 'Shows provider choices and the next project action.',
      states: ['provider needed', 'project action', 'complete'],
    },
    {
      id: 'SCR-02',
      title: 'Provider connection dialog',
      description: 'Uses the existing sign-in or API key form.',
      states: ['choose account', 'sign in', 'enter key', 'failed'],
    },
  ],
  flows: [
    {
      id: 'FLOW-01',
      title: 'Connect and continue',
      screenIds: ['SCR-01', 'SCR-02'],
      steps: [
        {
          from: 'SCR-01',
          to: 'SCR-02',
          label: 'Choose a provider',
          condition: 'A provider is needed',
        },
        {
          from: 'SCR-02',
          to: 'SCR-01',
          label: 'Show the next project action',
          condition: 'Provider connection is ready',
        },
        {
          from: 'SCR-02',
          to: 'SCR-01',
          label: 'Keep the provider options available',
          condition: 'Connection was canceled',
        },
      ],
    },
  ],
  tasks: [
    {
      id: 'T-01',
      title: 'Connect and continue from Project setup',
      description:
        'Integrate provider choices and readiness with the existing in-thread setup actions.',
      acceptanceCriteria: ['AC-01', 'AC-02'],
      requirementIds: ['REQ-01', 'REQ-02'],
      screenIds: ['SCR-01', 'SCR-02'],
      decisionIds: ['D-01'],
      rubricCriteria: ['RC-01'],
      files: [
        { path: 'src/lib/projectSetup/providerSetupSteps.ts', operation: 'modify' },
        { path: 'src/lib/projectSetup/projectSetup.ts', operation: 'modify' },
        { path: 'src/hooks/useSetupProvider/useSetupProvider.ts', operation: 'modify' },
        {
          path: 'src/hooks/useSetupProviderCta/useSetupProviderCta.tsx',
          operation: 'modify',
        },
        {
          path: 'src/components/ProjectSetup/SetupProgress/SetupProgress.tsx',
          operation: 'modify',
        },
        {
          path: 'src/components/ProjectSetup/SetupConversationProgress/SetupConversationProgress.tsx',
          operation: 'modify',
        },
        {
          path: 'src/components/ProjectSetup/SetupProviderDialog/SetupProviderDialog.tsx',
          operation: 'modify',
        },
        {
          path: 'src/components/ProjectSetup/SetupProviderConnect/SetupProviderConnect.tsx',
          operation: 'modify',
        },
        {
          path: 'src/components/AgentConversationPane/AgentConversationPane.tsx',
          operation: 'modify',
        },
        { path: 'src/pages/AgentCenterPage/AgentCenterPage.tsx', operation: 'modify' },
        {
          path: 'src/components/ClaudeAccount/ClaudeAccountChooser/ClaudeAccountChooser.tsx',
          operation: 'modify',
        },
        {
          path: 'src/components/CodexAccounts/CodexAccountChooser/CodexAccountChooser.tsx',
          operation: 'modify',
        },
        { path: 'tests/agentTypesApi.test.ts', operation: 'modify' },
        { path: 'tests/claudeProvider.test.ts', operation: 'modify' },
        {
          path: 'src/components/ProjectSetup/ProjectSetupBanner.tsx',
          operation: 'modify',
        },
        { path: 'tests/setupProvider.test.ts', operation: 'modify' },
        { path: 'tests/setupProgress.test.ts', operation: 'modify' },
        { path: 'tests/agentConversationRunner.test.ts', operation: 'modify' },
        {
          path: 'src/components/AgentTypePicker/AgentTypePicker.tsx',
          operation: 'modify',
        },
      ],
    },
  ],
  rubrics: [
    {
      id: 'RUB-01',
      title: 'Onboarding continuity',
      version: 1,
      criteria: [
        {
          id: 'RC-01',
          description: 'Users can connect and advance in the setup thread.',
          expectation:
            'Provider choices, recovery, and the ready-state action are usable through the normal UI.',
          weight: 1,
          critical: true,
          evidenceRequired: ['Test and UI review evidence'],
          evaluationIds: ['E-01', 'E-02'],
          requirementIds: ['REQ-01', 'REQ-02'],
        },
      ],
    },
  ],
  evaluations: [
    {
      id: 'E-01',
      title: 'Setup and conversation regressions',
      description: 'Run the repository test suite and TypeScript check.',
      method: 'automated_test',
      requirements: ['REQ-01', 'REQ-02'],
      rubricCriteria: ['RC-01'],
      taskIds: ['T-01'],
      expectedOutcome: 'Tests and typecheck pass.',
      evidenceRequired: ['Command results'],
    },
    {
      id: 'E-02',
      title: 'Setup flow review',
      description:
        'Check the normal setup entry point, account priority, cancel and failure recovery, and the ready handoff with controlled responses.',
      method: 'agent_review',
      requirements: ['REQ-01', 'REQ-02'],
      rubricCriteria: ['RC-01'],
      taskIds: ['T-01'],
      expectedOutcome: 'The provider dialog and next action work in the same thread.',
      evidenceRequired: ['Review notes and UI checks'],
    },
  ],
  productionEvaluations: [
    {
      id: 'PE-01',
      title: 'First-run continuation',
      description:
        'Check whether users reach the next action after connecting a provider.',
      metricName: 'In-thread continuation',
      metricDescription:
        'Observed users who connect and reach the next action in Project setup.',
      measurementMethod:
        'Observe first-run sessions after release and record steps or points of confusion.',
      dataSource: 'Manual first-run observation',
      target:
        'Observed users can reach the next action without guidance in General settings.',
      measurementWindow: 'First week after release',
      reviewer: 'Agent Center maintainer',
      requirements: ['REQ-01', 'REQ-02'],
    },
  ],
  decisions: [
    {
      id: 'D-01',
      title: 'Use the existing setup and provider surfaces',
      context:
        'Project setup already has a conversation, readiness checks, and provider dialogs.',
      decision:
        'Use current readiness to display provider actions and handoff inside that conversation, opening the existing account choosers for authentication.',
      alternatives: [
        {
          option: 'General settings entry point',
          rationale: 'Reuses existing settings, but requires a navigation round trip.',
        },
      ],
      rationale:
        'The setup thread can carry the user through connection without duplicating credential handling.',
      affectedRequirementIds: ['REQ-01', 'REQ-02'],
      affectedTaskIds: ['T-01'],
    },
  ],
})
