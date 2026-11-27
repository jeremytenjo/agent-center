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
 * forwards ask_user_question requests to the Agent Center chat through a
 * per-run question directory.
 */
export const inject = ['systemPrompt']

export function apply(ctx) {
  const featureId = process.env.AC_FEATURE_ID
  if (featureId) {
    const title = process.env.AC_FEATURE_TITLE || featureId
    const featureGoal = process.env.AC_FEATURE_GOAL
    const agentName = process.env.AC_AGENT_NAME
    const agentGoal = process.env.AC_AGENT_GOAL
    const planVersion = process.env.AC_PLAN_VERSION
    const briefing = process.env.AC_BRIEFING ? readBriefing(process.env.AC_BRIEFING) : ''
    const lines = [
      `You are the dedicated agent${agentName ? ` "${agentName}"` : ''} handling feature "${title}" (${featureId}).`,
      featureGoal ? `Feature goal: ${featureGoal}` : '',
      agentGoal ? `Your assigned goal: ${agentGoal.trim()}` : '',
      planVersion ? `Plan version: ${planVersion}` : '',
      'Load `.agents/skills/feature-agent/SKILL.md` and follow it. Run Agent Center with "$AC_CLI"; use it for decisions and questions, and validate structural plan edits. Propose decisions as drafts; never approve or accept them.',
      'When you create or save an image, show it inline in your reply using markdown image syntax: ![short description](path-or-url).',
      process.env.AGENT_CENTER_BROWSER_CONTROL_URL &&
      process.env.AGENT_CENTER_BROWSER_CONTROL_TOKEN
        ? 'You have access to the "agent-center-browser" MCP server (browser_list_tabs, browser_screenshot, browser_snapshot, browser_navigate, browser_click, browser_type, browser_press_key, browser_scroll, browser_eval, browser_wait), which directly controls the embedded Browser panel in Agent Center. When you need to view, test, or interact with a web page or the running dev server, use these tools on the Browser panel instead of opening an external browser.'
        : '',
      briefing ? `\n${briefing}` : '',
    ].filter(Boolean)
    ctx.systemPrompt.section({
      name: 'agent-center:feature-context',
      order: 20,
      text: lines.join('\n'),
      interpolate: false,
    })
  }
  installQuestionBridge(ctx)
}
