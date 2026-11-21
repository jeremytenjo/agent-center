import assert from 'node:assert/strict'
import test from 'node:test'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'

import { createFeatureManagerServer } from '../src/mcp/createServer/createServer'

import { createTempRepository } from './helpers/fixtures'

type ToolResponse = {
  isError?: boolean
  content: { type: string; text?: string }[]
  structuredContent?: Record<string, unknown>
}

function body(result: unknown): unknown {
  const response = result as ToolResponse
  const text = response.content.find((entry) => entry.type === 'text')?.text
  return text ? JSON.parse(text) : response.structuredContent
}

async function connectFixture(props: { root: string }) {
  const { server } = await createFeatureManagerServer({ root: props.root })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'feature-manager-test', version: '0.0.1' })
  await client.connect(clientTransport)
  return { server, client }
}

test('MCP exposes read tools and safe mutations but not approval mutations', async () => {
  const fixture = await createTempRepository()
  const { server, client } = await connectFixture({ root: fixture.root })
  try {
    const tools = await client.listTools()
    const names = new Set(tools.tools.map((tool) => tool.name))
    for (const name of [
      'feature_list',
      'feature_get',
      'feature_validate',
      'feature_discovery_get',
      'feature_approval_get',
      'task_list',
      'task_get',
      'task_ready',
      'task_context',
      'rubric_list',
      'rubric_get',
      'eval_list',
      'eval_get',
      'decision_list',
      'decision_get',
      'decision_dossier',
      'decision_drafts_list',
      'decision_propose',
      'decision_supersede',
      'decision_withdraw',
      'question_open',
      'question_propose_answer',
      'task_claim',
      'task_complete',
      'task_release',
      'task_block',
      'task_unblock',
      'task_start_review',
      'task_rework',
      'task_verify',
      'eval_record',
      'production_record',
    ]) {
      assert.ok(names.has(name), `expected tool ${name}`)
    }
    assert.equal(names.has('feature_approve'), false)
    assert.equal(names.has('rubric_approve'), false)
    assert.equal(names.has('decision_approve'), false)
    assert.equal(names.has('decision_accept'), false)
  } finally {
    await client.close()
    await server.close()
    await fixture.cleanup()
  }
})

test('MCP read tools return authoritative data', async () => {
  const fixture = await createTempRepository()
  const { server, client } = await connectFixture({ root: fixture.root })
  try {
    const list = await client.callTool({ name: 'feature_list', arguments: {} })
    const listBody = body(list) as { features: { id: string }[] }
    assert.equal(listBody.features[0].id, fixture.featureId)

    const detail = await client.callTool({
      name: 'feature_get',
      arguments: { featureId: fixture.featureId },
    })
    const detailBody = body(detail) as {
      feature: { summary: { id: string }; planVersion: string }
    }
    assert.equal(detailBody.feature.summary.id, fixture.featureId)
    assert.equal(detailBody.feature.planVersion, fixture.planVersion)

    const validation = await client.callTool({
      name: 'feature_validate',
      arguments: { featureId: fixture.featureId },
    })
    const validationBody = body(validation) as {
      blocking: boolean
      errors: { items: unknown[]; total: number }
    }
    assert.equal(validationBody.blocking, false)
    assert.equal(validationBody.errors.items.length, 0)
    assert.equal(validationBody.errors.total, 0)

    const ready = await client.callTool({
      name: 'task_ready',
      arguments: { featureId: fixture.featureId },
    })
    const readyBody = body(ready) as { ready: { id: string }[] }
    assert.equal(readyBody.ready[0].id, 'T-01')

    const context = await client.callTool({
      name: 'task_context',
      arguments: { taskId: 'T-01', featureId: fixture.featureId },
    })
    const contextBody = body(context) as {
      context: { task: { id: string }; feature: { problem: string } }
    }
    assert.equal(contextBody.context.task.id, 'T-01')
    assert.ok(contextBody.context.feature.problem.length > 0)
  } finally {
    await client.close()
    await server.close()
    await fixture.cleanup()
  }
})

test('MCP task lifecycle mutations enforce review and evidence', async () => {
  const fixture = await createTempRepository()
  const { server, client } = await connectFixture({ root: fixture.root })
  try {
    const claim = await client.callTool({
      name: 'task_claim',
      arguments: { taskId: 'T-01', featureId: fixture.featureId, agent: 'codex' },
    })
    const claimBody = body(claim) as { session: string; status: string }
    assert.equal(claimBody.status, 'in_progress')

    const complete = await client.callTool({
      name: 'task_complete',
      arguments: {
        taskId: 'T-01',
        featureId: fixture.featureId,
        agent: 'codex',
        session: claimBody.session,
      },
    })
    assert.equal((body(complete) as { status: string }).status, 'implemented')

    const review = await client.callTool({
      name: 'task_start_review',
      arguments: { taskId: 'T-01', featureId: fixture.featureId, by: 'reviewer' },
    })
    assert.equal((body(review) as { status: string }).status, 'in_review')

    const blockedVerify = await client.callTool({
      name: 'task_verify',
      arguments: { taskId: 'T-01', featureId: fixture.featureId, by: 'reviewer' },
    })
    assert.equal((blockedVerify as ToolResponse).isError, true)

    const evaluation = await client.callTool({
      name: 'eval_record',
      arguments: {
        featureId: fixture.featureId,
        evaluationId: 'E-01',
        result: 'pass',
        evaluatedBy: 'reviewer',
        evidence: [],
        findings: [],
        remediationTaskIds: [],
      },
    })
    const evaluationBody = body(evaluation) as { run: { result: string } }
    assert.equal(evaluationBody.run.result, 'pass')

    const verify = await client.callTool({
      name: 'task_verify',
      arguments: { taskId: 'T-01', featureId: fixture.featureId, by: 'reviewer' },
    })
    assert.equal((body(verify) as { status: string }).status, 'verified')

    const duplicateClaim = await client.callTool({
      name: 'task_claim',
      arguments: { taskId: 'T-01', featureId: fixture.featureId, agent: 'other' },
    })
    assert.equal((duplicateClaim as ToolResponse).isError, true)
  } finally {
    await client.close()
    await server.close()
    await fixture.cleanup()
  }
})

test('MCP records harness metadata and promotes failing runs', async () => {
  const fixture = await createTempRepository()
  const { server, client } = await connectFixture({ root: fixture.root })
  try {
    const evaluation = await client.callTool({
      name: 'eval_record',
      arguments: {
        featureId: fixture.featureId,
        evaluationId: 'E-01',
        result: 'fail',
        evaluatedBy: 'reviewer',
        evidence: [],
        findings: [],
        remediationTaskIds: [],
        harness: {
          agent: 'codex',
          model: 'gpt-test',
          toolCallCount: 11,
          retryCount: 2,
        },
      },
    })
    const evaluationBody = body(evaluation) as {
      run: {
        runId: string
        result: string
        harness?: { model?: string; toolCallCount?: number }
      }
    }
    assert.equal(evaluationBody.run.result, 'fail')
    assert.equal(evaluationBody.run.harness?.model, 'gpt-test')
    assert.equal(evaluationBody.run.harness?.toolCallCount, 11)

    const promoted = await client.callTool({
      name: 'eval_promote',
      arguments: {
        featureId: fixture.featureId,
        runId: evaluationBody.run.runId,
        promotedBy: 'reviewer',
        command: 'npm run test:feature -- sample-feature',
      },
    })
    const promotedBody = body(promoted) as {
      regressionCase: { caseId: string; sourceRunId: string }
    }
    assert.equal(promotedBody.regressionCase.caseId, 'RG-01')
    assert.equal(promotedBody.regressionCase.sourceRunId, evaluationBody.run.runId)
  } finally {
    await client.close()
    await server.close()
    await fixture.cleanup()
  }
})

test('MCP validates bounded inputs and returns clear errors', async () => {
  const fixture = await createTempRepository()
  const { server, client } = await connectFixture({ root: fixture.root })
  try {
    const invalid = await client.callTool({
      name: 'feature_get',
      arguments: {},
    })
    assert.equal((invalid as ToolResponse).isError, true)

    const missing = await client.callTool({
      name: 'feature_get',
      arguments: { featureId: 'missing-feature' },
    })
    assert.equal((missing as ToolResponse).isError, true)
    const missingBody = body(missing) as { error: { code: string } }
    assert.equal(missingBody.error.code, 'E_FEATURE_NOT_FOUND')
  } finally {
    await client.close()
    await server.close()
    await fixture.cleanup()
  }
})

test('MCP decision proposals stay drafts until a human accepts them', async () => {
  const fixture = await createTempRepository()
  const { server, client } = await connectFixture({ root: fixture.root })
  try {
    const propose = await client.callTool({
      name: 'decision_propose',
      arguments: {
        featureId: fixture.featureId,
        title: 'Use a durable queue',
        context: 'Delivery must survive a restart.',
        decision: 'Persist pending messages.',
        rationale: 'Recoverability matters.',
        tradeoffs: ['One migration.'],
        affectedRequirementIds: ['REQ-01'],
        affectedTaskIds: ['T-01'],
        author: { agent: 'Planner' },
      },
    })
    const proposeBody = body(propose) as {
      draft: { id: string; author: { type: string } }
      planImpact: { planVersion: string; invalidatesApproval: boolean }
    }
    assert.equal(proposeBody.draft.id, 'D-01')
    assert.equal(proposeBody.draft.author.type, 'agent')
    assert.equal(proposeBody.planImpact.invalidatesApproval, true)

    const dossier = await client.callTool({
      name: 'decision_dossier',
      arguments: { featureId: fixture.featureId },
    })
    const dossierBody = body(dossier) as {
      planVersion: string
      drafts: { id: string }[]
      approval: { approved: boolean }
    }
    assert.equal(dossierBody.planVersion, fixture.planVersion)
    assert.equal(dossierBody.approval.approved, true)
    assert.equal(dossierBody.drafts[0]?.id, 'D-01')
  } finally {
    await client.close()
    await server.close()
    await fixture.cleanup()
  }
})
