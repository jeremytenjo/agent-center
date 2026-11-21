import { readFileSync } from 'node:fs'
import { installQuestionBridge } from '../question-bridge/index.js'

const readBriefing = (path) => {
  try {
    return readFileSync(path, 'utf8').trim()
  } catch {
    return ''
  }
}

/**
 * DSH host plugin that adds the per-feature briefing and authority contract, and
 * forwards ask_user_question requests to the Feature Manager chat through a
 * per-run question directory.
 */
export const inject = ['systemPrompt']

export function apply(ctx) {
  const featureId = process.env.FM_FEATURE_ID
  if (featureId) {
    const title = process.env.FM_FEATURE_TITLE || featureId
    const featureGoal = process.env.FM_FEATURE_GOAL
    const agentName = process.env.FM_AGENT_NAME
    const agentGoal = process.env.FM_AGENT_GOAL
    const planVersion = process.env.FM_PLAN_VERSION
    const briefing = process.env.FM_BRIEFING ? readBriefing(process.env.FM_BRIEFING) : ''
    const lines = [
      `You are the dedicated agent${agentName ? ` "${agentName}"` : ''} handling feature "${title}" (${featureId}).`,
      featureGoal ? `Feature goal: ${featureGoal}` : '',
      agentGoal ? `Your assigned goal: ${agentGoal.trim()}` : '',
      planVersion ? `Plan version: ${planVersion}` : '',
      'Load `.agents/skills/feature-agent/SKILL.md` and follow it. Run Feature Manager with "$FM_CLI"; use it for decisions and questions, and validate structural plan edits. Propose decisions as drafts; never approve or accept them.',
      'When you create or save an image, show it inline in your reply using markdown image syntax: ![short description](path-or-url).',
      briefing ? `\n${briefing}` : '',
    ].filter(Boolean)
    ctx.systemPrompt.section({
      name: 'feature-manager:feature-context',
      order: 20,
      text: lines.join('\n'),
      interpolate: false,
    })
  }
  installQuestionBridge(ctx)
}
