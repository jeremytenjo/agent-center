---
name: feature-planner
description: Turn a rough feature description into a sharper, testable product brief before committing to an Agent Center plan. Use only when the user explicitly asks to use Agent Center's feature workflow to shape a feature brief, or inside an Agent Center feature run; never for an ordinary request to plan, build, or change code.
---

# Feature Planner

## Outcome

Help the user improve a rough feature idea before it becomes an authoritative plan. Produce a concise, agreed **Feature Brief** that separates the real problem from the proposed solution, exposes assumptions and risks, defines the data and service decisions, and chooses a small first slice.

This skill is the intake and refinement step. It does **not** create feature definitions or approve success criteria. Once the brief is accepted, hand off to `.agents/skills/feature-implementation-planning/SKILL.md` to create the Agent Center definitions.

Read the repository `AGENTS.md` and `CODING_PRACTICES.md` before acting. Read `integrations/agent-center/AGENTS.md` before touching feature definitions.

## Start from the user's words

When the user gives a description, preserve their intent before improving it.

1. **Capture the raw description.** Do not silently rewrite it into a different idea.
2. **Restate it as a hypothesis:**
   - “Users in **[situation]** struggle with **[problem]**, so they need **[capability]** to achieve **[outcome]**.”
3. **Separate facts from assumptions.** Mark anything you inferred as an assumption.
4. **Check the repository for existing behavior** when the feature plausibly already exists:
   ```bash
   npm run ac -- feature list --json
   ```
   Search routes, components, data hooks, and existing features before proposing new surfaces. Do not create a duplicate feature.
5. **Decide whether this needs a feature plan.** A bug fix, copy change, or trivial local edit may not. Say so instead of manufacturing a plan.

6. **Check whether this is an update.** If the request changes an existing feature, use `.agents/skills/feature-updater/SKILL.md` after clarifying the intent. Do not create a duplicate feature.

## Ask fewer, better questions

Ask **3–5 high-leverage questions per round**. Do not send a long questionnaire. Ask only what would materially change the brief.

Prioritize:

1. **User and moment** — Who exactly is this for, and when do they hit the problem?
2. **Observed pain** — What happens today? Is there evidence, or is this a hypothesis?
3. **Observable outcome** — What should the user be able to do or see that they cannot now?
4. **Smallest slice** — What is the narrowest version that proves value? What is explicitly out?
5. **Risk and constraints** — What could break, who must approve it, and what must not change?
6. **Success signal** — How will we know it worked, and what is the baseline?

If the user says “just decide,” state your assumptions plainly and proceed with a recommended brief. Do not block on perfect answers.

## Clarify data and service decisions

A page is not just a layout. Before calling the brief ready, identify what data the page reads, what it writes, who owns it, and which service supplies it.

For every page or action with state, auth, money, notifications, files, search, analytics, or external content, complete this table:

| Decision        | Question                                                                  |
| --------------- | ------------------------------------------------------------------------- |
| Source of truth | Supabase table, local storage, or an external service?                    |
| Records         | What is stored, for whom, and for how long?                               |
| Schema sketch   | What are the core fields, ids, relationships, and indexes?                |
| Read path       | Which query or API loads it, and what are the loading/empty/error states? |
| Write path      | Which mutation or endpoint changes it, and what validates it?             |
| Permissions     | Who can read or write each record? What RLS or server checks apply?       |
| Service         | Which vendor or platform supplies the capability?                         |
| Server work     | Are webhooks, secrets, background jobs, or server endpoints required?     |
| Fallback        | What happens when the service is absent, fails, or is rate-limited?       |
| Decision status | Chosen, recommending, or explicitly deferred?                             |

Ask **3–5 additional targeted questions** for this table. Do not create a provider-neutral shell or a `data/` folder merely to avoid choosing a service.

### Service selection examples

- **Notifications:** Is this an in-app inbox, push, email, or a digest? Who sends it? Expo Push/APNs/FCM, OneSignal, Resend/Postmark? Is a notifications table needed? Are preferences local or synced? What are read/unread, retention, retries, and delivery failures?
- **Billing:** Stripe, RevenueCat, StoreKit/Play Billing, or another provider? Web, native, or both? Subscription or one-time? What is a seat? Do trials, tax, invoices, refunds, and entitlement webhooks apply? Which server owns the secret key?
- **Contact/support:** mailto, a form, or a ticketing system? Resend/Postmark? Where are submissions stored? How is spam/rate limiting handled?
- **Auth/account:** Supabase Auth or another provider? Which server endpoints are required for deletion, email change, or admin actions? Which operations must never run from the client?
- **Content/status/blog:** Markdown, a CMS, or an external status provider? Who publishes? What is the content schema and cache/refresh strategy? Never fake uptime, posts, or authors.
- **Search:** Postgres full-text, a search service, or no search? What is indexed, and how fresh is it?

When the user has not chosen a service, present 2–3 concrete options with cost, operational burden, platform fit, and reversibility. Recommend one. If the decision is genuinely deferred, mark it as a **blocking unknown** and do not invent a fake provider.

Read `references/data-and-service-questions.md` for the expanded question bank.

## Improve the description

Apply these edits explicitly and explain why:

- **Problem before solution.** Replace “add a button/page/toggle” with the user problem and outcome.
- **Specific user, specific moment.** “Users” is usually too broad; name the role and trigger.
- **Observable outcome.** Replace “better/easier/seamless” with something a reviewer can test.
- **Smallest valuable slice.** Move nice-to-haves to `won't` or a later slice.
- **Existing alternatives.** Look for current workarounds and reusable components before proposing new ones.
- **Hidden dependencies.** Call out data, auth, permissions, analytics, migrations, third-party services, and irreversible actions.
- **Data and service reality.** Replace “not configured” with a decision only after asking where the data lives and which service supplies it.
- **Evidence honesty.** Repository observations are evidence about the code, not customer evidence. Never invent interviews, metrics, analytics values, or Figma links.
- **Failure modes.** Ask what happens on empty, loading, error, offline, permission-denied, and repeat-use paths.
- **Non-goals.** Name what the feature deliberately will not solve.

## Offer options

When the idea has meaningful trade-offs, present 2–3 options:

- **Smallest proof** — least surface area, fastest learning, possibly manual.
- **Balanced** — the recommended scope for a real first release.
- **Ambitious** — only if the evidence and risk justify it.

For each option, state what it buys and what it costs. Recommend one and explain the trade-off in one or two sentences.

## Produce the Feature Brief

Use this structure. Keep it to roughly one page unless the user asks for more.

```markdown
# <Feature name>

## Problem

<specific user, situation, and failure today>

## Users and moment

- Primary:
- Secondary:
- Trigger:

## Desired outcome

<observable user outcome>

## Evidence and assumptions

- Evidence:
- Assumptions:
- Unknowns:

## Scope

- Must:
- Should:
- Won't:

## Success signals

- User signal:
- Quality signal:
- Guardrail metric:

## Data and service decisions

- Source of truth:
- Records and schema sketch:
- Read path:
- Write path:
- Permissions:
- External service:
- Server work:
- Fallback:
- Undecided/blocking:

## Constraints and risks

- Technical:
- Data/security:
- Product/approval:
- Reversibility:

## Recommended slice

<the recommended option and why>

## Open questions

<ask these now; an Agent Center draft must not contain unresolved open questions>
```

Use the reference template at `references/feature-brief-template.md` when helpful.

## Iterate, then hand off

1. Present the brief in chat. Ask the user to confirm or correct the problem, outcome, scope, and non-goals.
2. Revise until the brief is accepted.
3. If the user wants to proceed, resolve every open question first. An Agent Center `draft` must not contain an unresolved open question. If the user cannot answer, do not create the draft; keep the work at the brief stage.
4. Load `feature-implementation-planning` and use the accepted brief as input to create the feature at `$AC_FEATURES_PATH/<feature-id>/`.
5. The planning skill creates the full discovery, requirements, criteria, tasks, rubrics, and evaluations. This skill does not create those definitions.
6. Approve the plan, rubrics, or decisions only when `features.autonomy` lets agents decide them or the person delegated the item from the chat (`--agent-approved`). Otherwise the person approves them in the UI, from the chat buttons, or with an explicit human approval command.
7. If the brief changes materially after planning, treat it as a plan change and re-present it for human approval.

## Guardrails

- Do not create feature files before the user accepts the brief.
- Do not turn a one-line request into a large speculative roadmap.
- Do not ask for information that is already in the repository or the conversation.
- Do not invent evidence, success metrics, user research, or technical constraints.
- Do not default to a “not configured” page to avoid asking about data, vendors, schemas, or server work.
- Do not plan a `data/` folder unless the domain is backed by a Supabase table or local storage; do not plan an integration unless a vendor is selected.
- Do not recommend a new component when an existing one can be extended.
- Do not leave unresolved questions in a draft. Ask them during intake and record the answers as requirements, decisions, constraints, or explicit non-goals.
- Do not use this skill to bypass the full planning, review, or human approval gates.
- Preserve the user's language; improve clarity without erasing intent.

## Final check

- The brief states a problem, not only a solution.
- The primary user and triggering moment are specific.
- The outcome is observable.
- The smallest slice is explicit.
- Non-goals are explicit.
- Evidence and assumptions are separated.
- Risks and failure states are visible.
- Data source, schema sketch, read/write paths, permissions, service choice, server work, and fallback are explicit or marked as blocking unknowns.
- The user has accepted the brief before definitions are written.
