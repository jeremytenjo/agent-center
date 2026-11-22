import { defineFeature } from '@feature-manager/schemas/define'

export default defineFeature({
  "id": "shared-provider-events",
  "title": "Shared provider conversation events",
  "status": "draft",
  "description": "Normalize Codex and DeepSeek activity into a shared contract for feature and standalone conversations.",
  "discovery": {
    "problem": "Chat paths interpret provider events differently, making activity and status inconsistent between agent runtimes and conversation types.",
    "targetUsers": [
      "Agent Center users",
      "Agent Center maintainers"
    ],
    "userNeeds": [
      {
        "id": "UN-01",
        "description": "See accurate messages, tool activity, approvals, and turn status across supported agents.",
        "role": "Agent Center user"
      },
      {
        "id": "UN-02",
        "description": "Integrate provider events without embedding provider-specific protocol details in the chat UI.",
        "role": "Agent Center maintainer"
      }
    ],
    "desiredOutcome": "Both chat paths consume a consistent conversation event model while existing runtime semantics remain intact.",
    "evidence": [
      {
        "id": "EV-01",
        "description": "The feature runner maps DeepSeek tool activity while the standalone runner stores text and exposes progress; Codex history is handled separately.",
        "source": "Repository inspection: src/server/agents/agentRunner and conversationRunner",
        "type": "observation"
      }
    ],
    "assumptions": [],
    "openQuestions": [],
    "constraints": [
      "Keep existing runtime permissions, session resume, recovery, state ownership and repository boundaries.",
      "Use existing local storage and Vite API; do not add a database or service."
    ],
    "nonGoals": [
      "Add new providers or replace DeepSeek Harness with direct API calls.",
      "Introduce ACP, a new transport, or a visual redesign."
    ],
    "successMetrics": [
      {
        "id": "SM-01",
        "name": "Event coverage",
        "description": "Supported representative provider events render consistently across conversation types.",
        "type": "quality",
        "measurement": "Automated adapter and conversation tests."
      }
    ]
  },
  "requirements": [
    {
      "id": "REQ-01",
      "title": "Normalized events",
      "description": "Translate supported Codex and DeepSeek messages, tool activity, approvals and turn status into a shared typed provider-neutral contract, preserving identifiers and relevant details.",
      "priority": "must",
      "userNeedIds": [
        "UN-01",
        "UN-02"
      ]
    },
    {
      "id": "REQ-02",
      "title": "Consistent chat presentation",
      "description": "Use the shared model in standalone and feature chat for supported live activity while preserving stored conversation history and existing interaction controls.",
      "priority": "must",
      "userNeedIds": [
        "UN-01"
      ]
    },
    {
      "id": "REQ-03",
      "title": "Safe lifecycle",
      "description": "Preserve ordering, terminal outcomes, stop, failures, session recovery and existing permission behavior; do not invent unavailable provider events.",
      "priority": "must",
      "userNeedIds": [
        "UN-01",
        "UN-02"
      ]
    }
  ],
  "acceptanceCriteria": [
    {
      "id": "AC-01",
      "description": "Representative Codex and DeepSeek message, tool, approval and lifecycle inputs map to documented shared events without fabricating unsupported activity.",
      "requirementIds": [
        "REQ-01"
      ],
      "verification": {
        "type": "automated",
        "method": "Replay representative native events in adapter tests."
      }
    },
    {
      "id": "AC-02",
      "description": "Both chat types consume normalized activity and continue showing prior messages, pending interactions and running status.",
      "requirementIds": [
        "REQ-02"
      ],
      "verification": {
        "type": "automated",
        "method": "Run conversation and runner integration tests."
      }
    },
    {
      "id": "AC-03",
      "description": "Completion, failure, interruption and resume remain correct and existing permission responses are preserved.",
      "requirementIds": [
        "REQ-03"
      ],
      "verification": {
        "type": "automated",
        "method": "Run runtime and recovery regression tests plus full test suite."
      }
    }
  ],
  "screens": [
    {
      "id": "SCR-01",
      "title": "Agent conversation",
      "description": "Standalone and feature agent chat thread.",
      "route": "/",
      "states": [
        "empty",
        "running",
        "approval",
        "completed",
        "failed"
      ]
    }
  ],
  "flows": [
    {
      "id": "FLOW-01",
      "title": "Send and observe a turn",
      "screenIds": [
        "SCR-01"
      ],
      "steps": []
    }
  ],
  "tasks": [
    {
      "id": "T-01",
      "title": "Unify provider event handling",
      "description": "Implement and integrate the common provider event contract and verify the existing chat lifecycle.",
      "dependsOn": [],
      "acceptanceCriteria": [
        "AC-01",
        "AC-02",
        "AC-03"
      ],
      "requirementIds": [
        "REQ-01",
        "REQ-02",
        "REQ-03"
      ],
      "screenIds": [
        "SCR-01"
      ],
      "rubricCriteria": [
        "RC-01"
      ],
      "files": [
        {
          "path": "src/server/agents/agentRunner/agentRunner.ts",
          "operation": "modify"
        },
        {
          "path": "src/server/agents/conversationRunner/conversationRunner.ts",
          "operation": "modify"
        },
        {
          "path": "src/hooks/useConversation.ts",
          "operation": "modify"
        },
        {
          "path": "src/components/AgentConversationPane/AgentConversationPane.tsx",
          "operation": "modify"
        },
        {
          "path": "src/components/ConversationThread/ConversationThread.tsx",
          "operation": "modify"
        },
        {
          "path": "tests/agentConversationRunner.test.ts",
          "operation": "modify"
        },
        {
          "path": "src/schemas/providerEvent.schema.ts",
          "operation": "create"
        },
        {
          "path": "src/server/agents/providerEvents/providerEvents.ts",
          "operation": "create"
        },
        {
          "path": "tests/providerEvents.test.ts",
          "operation": "create"
        }
      ],
      "complexity": "large"
    }
  ],
  "rubrics": [
    {
      "id": "RUB-01",
      "title": "Provider event correctness",
      "version": 1,
      "criteria": [
        {
          "id": "RC-01",
          "description": "Chat activity is faithful and lifecycle behavior is preserved.",
          "expectation": "Supported events are normalized and visible for both providers and chats without regressions or fabricated states.",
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
            "REQ-03"
          ]
        }
      ]
    }
  ],
  "evaluations": [
    {
      "id": "E-01",
      "title": "Provider and chat regression tests",
      "description": "Run representative event and chat lifecycle tests and full suite.",
      "method": "automated_test",
      "requirements": [
        "REQ-01",
        "REQ-02",
        "REQ-03"
      ],
      "rubricCriteria": [
        "RC-01"
      ],
      "taskIds": [
        "T-01"
      ],
      "expectedOutcome": "Tests and typecheck pass.",
      "evidenceRequired": []
    },
    {
      "id": "E-02",
      "title": "Lifecycle review",
      "description": "Review end-to-end handling of supported events, pending approvals, errors, stop and recovery against the contract.",
      "method": "agent_review",
      "requirements": [
        "REQ-01",
        "REQ-02",
        "REQ-03"
      ],
      "rubricCriteria": [
        "RC-01"
      ],
      "taskIds": [
        "T-01"
      ],
      "expectedOutcome": "All paths preserve existing behavior and avoid fabricated events.",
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
    "notes": "Review shared event model and regression evidence."
  },
  "metadata": {
    "owners": [],
    "tags": [
      "chat",
      "providers"
    ]
  }
})
