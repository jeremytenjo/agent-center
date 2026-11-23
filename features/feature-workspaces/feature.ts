import { defineFeature } from '@feature-manager/schemas/define'

export default defineFeature({
  "id": "feature-workspaces",
  "title": "Persistent feature workspaces",
  "status": "draft",
  "description": "Switch between feature workspaces with isolated panels and persistent processes.",
  "discovery": {
    "problem": "Working on multiple features requires switching between independent checkouts, previews, terminals and agents without losing their context.",
    "targetUsers": [
      "Agent Center users"
    ],
    "userNeeds": [
      {
        "id": "UN-01",
        "description": "Work on multiple features concurrently and return to each feature with its environment intact.",
        "role": "Agent Center user"
      }
    ],
    "desiredOutcome": "Each feature has an isolated workspace whose panels and processes remain associated with that feature across switches and application restarts.",
    "evidence": [
      {
        "id": "EV-01",
        "description": "The workspace selector lists Git worktrees; panel layouts are stored globally and dev server state is held in process memory.",
        "source": "Repository inspection: workspace selection, layouts and dev server manager",
        "type": "observation"
      }
    ],
    "assumptions": [],
    "openQuestions": [],
    "constraints": [
      "Preserve existing worktrees, unmerged changes, user data and feature approval gates.",
      "Keep feature definitions and execution state in the canonical repository; keep repository access server-side."
    ],
    "nonGoals": [
      "Automatically delete or merge legacy agent worktrees."
    ],
    "successMetrics": [
      {
        "id": "SM-01",
        "name": "Workspace restoration",
        "description": "Switching and reopening restore each workspace without mixing panel data.",
        "type": "quality",
        "measurement": "Automated workspace isolation and process reconnection tests."
      }
    ]
  },
  "requirements": [
    {
      "id": "REQ-01",
      "title": "Workspace identity",
      "description": "Represent Main and each feature as distinct workspaces associated with their own checkouts.",
      "priority": "must",
      "userNeedIds": [
        "UN-01"
      ]
    },
    {
      "id": "REQ-02",
      "title": "Panel isolation",
      "description": "Share the dock panel layout across a project while scoping panel data, tabs, selections and preview state to the selected workspace.",
      "priority": "must",
      "userNeedIds": [
        "UN-01"
      ]
    },
    {
      "id": "REQ-03",
      "title": "Persistent processes",
      "description": "Keep terminal sessions and feature dev servers running across switches and reconnect after application restart; report stopped processes truthfully.",
      "priority": "must",
      "userNeedIds": [
        "UN-01"
      ]
    },
    {
      "id": "REQ-04",
      "title": "Safe transition",
      "description": "Preserve existing per-agent worktrees and unmerged changes, while using one branch and worktree for new feature workspaces.",
      "priority": "must",
      "userNeedIds": [
        "UN-01"
      ]
    }
  ],
  "acceptanceCriteria": [
    {
      "id": "AC-01",
      "description": "Main and two features have distinct workspace identities and checkouts, and can run concurrently.",
      "requirementIds": [
        "REQ-01"
      ],
      "verification": {
        "type": "automated",
        "method": "Run workspace isolation, lifecycle, recovery and regression tests."
      }
    },
    {
      "id": "AC-02",
      "description": "Switching workspaces keeps the project panel layout while restoring each workspace’s tabs and data without exposing stale data from another workspace.",
      "requirementIds": [
        "REQ-02"
      ],
      "verification": {
        "type": "automated",
        "method": "Run workspace isolation, lifecycle, recovery and regression tests."
      }
    },
    {
      "id": "AC-03",
      "description": "Terminals and dev servers survive workspace switches and application restart or clearly report a stopped process and allow recovery.",
      "requirementIds": [
        "REQ-03"
      ],
      "verification": {
        "type": "automated",
        "method": "Run workspace isolation, lifecycle, recovery and regression tests."
      }
    },
    {
      "id": "AC-04",
      "description": "Existing worktrees and unmerged changes remain accessible without automatic deletion or merge.",
      "requirementIds": [
        "REQ-04"
      ],
      "verification": {
        "type": "automated",
        "method": "Run workspace isolation, lifecycle, recovery and regression tests."
      }
    }
  ],
  "screens": [
    {
      "id": "SCR-01",
      "title": "Feature workspace",
      "description": "Workspace selector and dockable feature panels.",
      "route": "/workspace",
      "states": [
        "loading",
        "ready",
        "error"
      ]
    }
  ],
  "flows": [
    {
      "id": "FLOW-01",
      "title": "Switch and restore workspaces",
      "screenIds": [
        "SCR-01"
      ],
      "steps": []
    }
  ],
  "tasks": [
    {
      "id": "T-01",
      "title": "Implement persistent feature workspaces",
      "description": "Scope the workspace experience and process lifecycle to feature workspaces while preserving legacy data.",
      "dependsOn": [],
      "acceptanceCriteria": [
        "AC-01",
        "AC-02",
        "AC-03",
        "AC-04"
      ],
      "requirementIds": [
        "REQ-01",
        "REQ-02",
        "REQ-03",
        "REQ-04"
      ],
      "screenIds": [
        "SCR-01"
      ],
      "rubricCriteria": [
        "RC-01"
      ],
      "files": [
        {
          "path": "src/App.tsx",
          "operation": "modify"
        },
        {
          "path": "src/pages/FeatureDetailPage/FeatureDetailPage.tsx",
          "operation": "modify"
        },
        {
          "path": "src/components/SectionApprovalBar/SectionApprovalBar.tsx",
          "operation": "modify"
        },
        {
          "path": "tests/featureArchiveUi.test.ts",
          "operation": "modify"
        },
        {
          "path": "desktop/main.ts",
          "operation": "modify"
        },
        {
          "path": "src/components/PreviewWorkspace/NativePreview.tsx",
          "operation": "modify"
        },
        {
          "path": "src/components/DockableWorkspace/DockableWorkspace.tsx",
          "operation": "modify"
        },
        {
          "path": "src/components/DesktopTitleBar/DesktopTitleBar.tsx",
          "operation": "modify"
        },
        {
          "path": "src/components/SourceControl/SourceControlPanel.tsx",
          "operation": "modify"
        },
        {
          "path": "src/lib/npmScriptRuns.ts",
          "operation": "modify"
        },
        {
          "path": "src/components/WorkspaceNpmScripts/WorkspaceNpmScripts.tsx",
          "operation": "modify"
        },
        {
          "path": "src/components/WorkspaceTerminal/TerminalDock.tsx",
          "operation": "modify"
        },
        {
          "path": "src/components/WorkspaceTerminal/WorkspaceTerminal.tsx",
          "operation": "modify"
        },
        {
          "path": "src/pages/WorkspacePage/WorkspacePage.tsx",
          "operation": "modify"
        },
        {
          "path": "src/pages/WorkspacePage/WorkspaceDock.tsx",
          "operation": "modify"
        },
        {
          "path": "src/pages/AgentCenterPage/AgentCenterPage.tsx",
          "operation": "modify"
        },
        {
          "path": "src/pages/FeaturesListPage/FeaturesListPage.tsx",
          "operation": "modify"
        },
        {
          "path": "src/lib/workspaceServers.ts",
          "operation": "modify"
        },
        {
          "path": "src/lib/workspaceScope/workspaceScope.ts",
          "operation": "modify"
        },
        {
          "path": "src/core/repositories/listProjectWorkspaces/listProjectWorkspaces.ts",
          "operation": "modify"
        },
        {
          "path": "src/core/repositories/workspaceSettings/workspaceSettings.ts",
          "operation": "modify"
        },
        {
          "path": "src/core/agents/agentRuntimeRoot/resolveAgentRuntimeRoot.ts",
          "operation": "modify"
        },
        {
          "path": "src/core/features/createFeatureDraft/createFeatureDraft.ts",
          "operation": "modify"
        },
        {
          "path": "src/server/workspaces/devServers.ts",
          "operation": "modify"
        },
        {
          "path": "src/server/agentCenterApi.ts",
          "operation": "modify"
        },
        {
          "path": "tests/workspaceSettings.test.ts",
          "operation": "modify"
        },
        {
          "path": "tests/workspaceTerminal.test.ts",
          "operation": "modify"
        },
        {
          "path": "tests/workspaceDevServers.test.ts",
          "operation": "modify"
        },
        {
          "path": "tests/workspaceLayout.test.ts",
          "operation": "modify"
        },
        {
          "path": "tests/workspaceSwitching.test.ts",
          "operation": "modify"
        },
        {
          "path": "tests/featureWorktrees.test.ts",
          "operation": "modify"
        },
        {
          "path": "tests/featureAgents.test.ts",
          "operation": "modify"
        },
        {
          "path": "tests/agentWorktree.test.ts",
          "operation": "modify"
        }
      ],
      "complexity": "large"
    }
  ],
  "rubrics": [
    {
      "id": "RUB-01",
      "title": "Workspace isolation and recovery",
      "version": 1,
      "criteria": [
        {
          "id": "RC-01",
          "description": "Workspace identity, isolation, process recovery and existing work are preserved.",
          "expectation": "Switching, reopening and failure handling do not mix workspaces or discard work.",
          "weight": 1,
          "critical": true,
          "evidenceRequired": [],
          "evaluationIds": [
            "E-01",
            "E-02"
          ],
          "requirementIds": [
            "REQ-01",
            "REQ-02",
            "REQ-03",
            "REQ-04"
          ]
        }
      ]
    }
  ],
  "evaluations": [
    {
      "id": "E-01",
      "title": "Workspace regression suite",
      "description": "Exercise workspace switching, persistence and processes.",
      "method": "automated_test",
      "requirements": [
        "REQ-01",
        "REQ-02",
        "REQ-03",
        "REQ-04"
      ],
      "rubricCriteria": [
        "RC-01"
      ],
      "taskIds": [
        "T-01"
      ],
      "expectedOutcome": "Workspace tests, full suite and typecheck pass.",
      "evidenceRequired": []
    },
    {
      "id": "E-02",
      "title": "Workspace lifecycle review",
      "description": "Review switching, reconnection, legacy data and failure behavior.",
      "method": "agent_review",
      "requirements": [
        "REQ-01",
        "REQ-02",
        "REQ-03",
        "REQ-04"
      ],
      "rubricCriteria": [
        "RC-01"
      ],
      "taskIds": [
        "T-01"
      ],
      "expectedOutcome": "Workspace isolation and legacy preservation hold.",
      "evidenceRequired": []
    }
  ],
  "productionEvaluations": [],
  "decisions": [],
  "repositoryConstraints": [
    "All repository access stays server-side and within the configured root."
  ],
  "approval": {
    "requiredReviewers": [],
    "notes": "Review feature workspace lifecycle and preservation."
  },
  "metadata": {
    "owners": [],
    "tags": [
      "workspace"
    ]
  }
})
