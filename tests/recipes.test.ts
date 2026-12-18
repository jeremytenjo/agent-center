import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createRecipeScheduler,
  recipeSchedulerEnabled,
} from '../desktop/recipeScheduler/recipeScheduler'
import {
  addRecipe,
  builtinRecipeFiles,
  claimDueRecipeRuns,
  cronProblem,
  formatNextRun,
  listRecipeSummaries,
  listRecipes,
  nextCronRun,
  parseRecipe,
  peekRecipeSchedules,
  planRecipeSchedules,
  previousCronRun,
  readRecipeDetail,
  readRecipeHabits,
  readRecipeState,
  recipeSetupBrief,
  recipeWorkFolder,
  recordRecipeRunFailed,
  recordRecipeRunStarted,
  removeRecipe,
  setRecipeOn,
} from '../src/modules/recipes/core'
import { agentConversationSchema } from '../src/schemas/agentType.schema'
import type { RecipeStateFile } from '../src/schemas/recipe.schema'

const temporary = (): string => mkdtempSync(join(tmpdir(), 'ac-recipes-'))

const writeRecipe = (root: string, id: string, markdown: string) => {
  const folder = join(root, '.agent-center', 'recipes', id)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'RECIPE.md'), markdown)
}

const writeSchedules = (root: string, id: string, schedules: unknown) => {
  const { folder } = recipeWorkFolder({ root, id })
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'schedules.json'), JSON.stringify(schedules))
}

const customRecipe = `---
name: Inbox zero
icon: 📥
description: Every evening, a short list of what still needs a reply.
color: #336699
---

## About

Keeps the inbox honest.

## What it sets up

- Schedule: Every day at 18:00
- Safe: Read-only

## Example

Title: Inbox for today

Two threads still need you.

Card: 2 replies owed
Options: Show them | Later

## Setting it up

Ask which inbox, then write schedules.json.

## Each run

List the threads that need a reply.
`

const weekdayNine = {
  schedules: [{ id: 'morning', title: 'Weekdays at 9:00', cron: '0 9 * * 1-5' }],
}

test('every built-in recipe parses, and the habit one is habit-only', async () => {
  const root = temporary()
  const { recipes, errors } = await listRecipes({ root })
  assert.deepEqual(errors, [])
  assert.deepEqual(
    recipes.map((recipe) => recipe.id).sort(),
    builtinRecipeFiles.map((file) => file.id).sort(),
  )
  const options = recipes.find((recipe) => recipe.id === 'show-a-few-options')
  assert.ok(options?.habit)
  assert.equal(options?.setup, undefined)
  const standup = recipes.find((recipe) => recipe.id === 'daily-standup')
  assert.ok(standup?.setup && standup.eachRun)
  assert.equal(standup?.color, '#c9783f')
  assert.equal(standup?.examples.length, 2)
  assert.equal(standup?.examples[0]?.title, 'Standup for Tuesday')
  assert.equal(standup?.examples[0]?.card, 'Standup ready')
  assert.deepEqual(standup?.examples[0]?.options, ['Copy it', 'Make it shorter'])
})

test('a recipe file parses its sections, with an unquoted colour', () => {
  const { recipe } = parseRecipe({
    id: 'inbox-zero',
    markdown: customRecipe,
    source: 'project',
  })
  assert.equal(recipe.name, 'Inbox zero')
  assert.equal(recipe.color, '#336699')
  assert.deepEqual(recipe.adds, [
    { label: 'Schedule', text: 'Every day at 18:00' },
    { label: 'Safe', text: 'Read-only' },
  ])
  assert.equal(recipe.about, 'Keeps the inbox honest.')
  assert.equal(recipe.examples[0]?.body, 'Two threads still need you.')
})

test('invalid recipe files explain what is wrong', () => {
  assert.throws(
    () => parseRecipe({ id: 'x', markdown: '# no front matter', source: 'project' }),
    /front matter/,
  )
  assert.throws(
    () =>
      parseRecipe({
        id: 'x',
        markdown: '---\nname: X\nicon: 🧪\n---\n\n## Setting it up\n\nAsk.\n',
        source: 'project',
      }),
    /description/,
  )
  assert.throws(
    () =>
      parseRecipe({
        id: 'x',
        markdown: `---\nname: X\nicon: 🧪\ndescription: d\n---\n\n## Habit\n\n${'a'.repeat(900)}\n`,
        source: 'project',
      }),
    /under 800/,
  )
  assert.throws(
    () =>
      parseRecipe({
        id: 'x',
        markdown: '---\nname: X\nicon: 🧪\ndescription: d\n---\n\n## About\n\nHi.\n',
        source: 'project',
      }),
    /Setting it up/,
  )
})

test('project recipes add to the built-ins and replace one with the same id', async () => {
  const root = temporary()
  writeRecipe(root, 'inbox-zero', customRecipe)
  writeRecipe(root, 'daily-standup', customRecipe.replace('Inbox zero', 'My standup'))
  writeRecipe(root, 'Bad_Name', customRecipe)
  writeRecipe(root, 'broken', '---\nname: [\n---\n')
  const { recipes, errors } = await listRecipes({ root })
  const standup = recipes.find((recipe) => recipe.id === 'daily-standup')
  assert.equal(standup?.name, 'My standup')
  assert.equal(standup?.source, 'project')
  assert.equal(standup?.overridesBuiltIn, true)
  assert.ok(
    recipes.some((recipe) => recipe.id === 'inbox-zero' && recipe.source === 'project'),
  )
  assert.equal(errors.length, 2)
  assert.ok(errors.some((error) => /lowercase/.test(error.message)))
  assert.ok(errors.some((error) => /icon/.test(error.message)))
})

test('cron: weekdays, steps, and the day-of-month or day-of-week rule', () => {
  // Friday 17 Dec 2027, 10:00 local time
  const friday = new Date(2027, 11, 17, 10, 0)
  assert.deepEqual(
    nextCronRun({ cron: '0 9 * * 1-5', after: friday }).at,
    new Date(2027, 11, 20, 9, 0),
  )
  assert.deepEqual(
    nextCronRun({ cron: '*/15 * * * *', after: new Date(2027, 0, 1, 8, 7) }).at,
    new Date(2027, 0, 1, 8, 15),
  )
  // The 1st of the month or any Monday: Monday 3 Jan 2028 comes first.
  assert.deepEqual(
    nextCronRun({ cron: '0 8 1 * mon', after: new Date(2027, 11, 28) }).at,
    new Date(2028, 0, 1, 8, 0),
  )
  assert.deepEqual(
    nextCronRun({ cron: '30 21 * * *', after: new Date(2027, 5, 1, 21, 30) }).at,
    new Date(2027, 5, 2, 21, 30),
  )
  assert.equal(nextCronRun({ cron: '0 0 31 2 *', after: new Date(2027, 0, 1) }).at, null)
  assert.match(cronProblem({ cron: '0 9 * *' }).problem ?? '', /five fields/)
  assert.match(cronProblem({ cron: '61 9 * * *' }).problem ?? '', /minute/)
  assert.match(cronProblem({ cron: '0,,5 9 * * *' }).problem ?? '', /minute/)
  assert.match(cronProblem({ cron: '0, 9 * * *' }).problem ?? '', /minute/)
  assert.match(cronProblem({ cron: '1- 9 * * *' }).problem ?? '', /minute/)
  assert.match(cronProblem({ cron: '*/5/2 * * * *' }).problem ?? '', /too many/)
  assert.match(cronProblem({ cron: '1-5-7 * * * *' }).problem ?? '', /too many/)
  assert.equal(cronProblem({ cron: '0 9 * * sun,sat' }).problem, null)
  assert.deepEqual(
    previousCronRun({ cron: '0 9 * * *', atOrBefore: new Date(2027, 2, 12, 10, 0) }).at,
    new Date(2027, 2, 12, 9, 0),
  )
  assert.deepEqual(
    previousCronRun({ cron: '0 9 * * *', atOrBefore: new Date(2027, 2, 12, 8, 59) }).at,
    new Date(2027, 2, 11, 9, 0),
  )
})

test('schedules fire once when due, skip when too late, and never before switch-on', () => {
  const schedule = { id: 'morning', title: 'Mornings', cron: '0 9 * * *' }
  const state = (onSince: Date, lastRunAt?: Date): RecipeStateFile => ({
    schemaVersion: 1,
    recipes: {
      standup: {
        on: true,
        addedAt: onSince.toISOString(),
        onSince: onSince.toISOString(),
      },
    },
    schedules: lastRunAt
      ? { 'standup:morning': { lastRunAt: lastRunAt.toISOString() } }
      : {},
    runs: [],
  })
  const plan = (current: RecipeStateFile, now: Date) =>
    planRecipeSchedules({
      recipeId: 'standup',
      schedules: [schedule],
      state: current,
      now,
    }).steps
  const yesterdayEvening = new Date(2027, 2, 9, 20, 0)
  assert.deepEqual(plan(state(yesterdayEvening), new Date(2027, 2, 10, 8, 59)), [])
  const due = plan(state(yesterdayEvening), new Date(2027, 2, 10, 9, 0, 30))
  assert.equal(due[0]?.kind, 'fire')
  assert.deepEqual(
    plan(
      state(yesterdayEvening, new Date(2027, 2, 10, 9, 0, 30)),
      new Date(2027, 2, 10, 9, 5),
    ),
    [],
  )
  const late = plan(state(yesterdayEvening), new Date(2027, 2, 10, 22, 0))
  assert.equal(late[0]?.kind, 'skip')
  const off = state(yesterdayEvening)
  off.recipes.standup!.on = false
  assert.deepEqual(plan(off, new Date(2027, 2, 10, 9, 1)), [])
  // Switched on after today's run time: nothing to catch up.
  assert.deepEqual(
    plan(state(new Date(2027, 2, 10, 9, 30)), new Date(2027, 2, 10, 10, 0)),
    [],
  )
  // Multi-day sleep: missed Tuesday (>12h ago) is skipped, Wednesday (1h ago) still fires.
  const multiDay = plan(
    state(new Date(2027, 2, 8, 9, 0), new Date(2027, 2, 8, 9, 0)),
    new Date(2027, 2, 10, 10, 0),
  )
  assert.deepEqual(
    multiDay.map((step) => ({ kind: step.kind, dueAt: step.dueAt })),
    [
      { kind: 'skip', dueAt: new Date(2027, 2, 9, 9, 0).toISOString() },
      { kind: 'fire', dueAt: new Date(2027, 2, 10, 9, 0).toISOString() },
    ],
  )
})

test('adding a recipe, claiming its runs once, pausing it and removing it', async () => {
  const root = temporary()
  const added = new Date(2027, 2, 9, 20, 0)
  const result = await addRecipe({ root, id: 'daily-standup', now: added })
  assert.equal(result.needsSetup, true)
  await assert.rejects(addRecipe({ root, id: 'daily-standup' }), /already added/)

  let { recipes } = await listRecipeSummaries({ root, conversations: [], now: added })
  assert.equal(
    recipes.find((recipe) => recipe.id === 'daily-standup')?.state,
    'settingUp',
  )

  writeSchedules(root, 'daily-standup', {
    schedules: [{ id: 'x', title: 'X', cron: 'nope' }],
  })
  ;({ recipes } = await listRecipeSummaries({ root, conversations: [], now: added }))
  const broken = recipes.find((recipe) => recipe.id === 'daily-standup')
  assert.equal(broken?.state, 'settingUp')
  assert.match(broken?.problem ?? '', /five fields/)

  writeSchedules(root, 'daily-standup', weekdayNine)
  // Wednesday 10 Mar 2027 at 9:00:20
  const nine = new Date(2027, 2, 10, 9, 0, 20)
  assert.deepEqual(await peekRecipeSchedules({ root, now: nine }), {
    due: true,
    active: true,
    next: { at: new Date(2027, 2, 11, 9, 0).toISOString(), recipeName: 'Daily standup' },
  })
  const first = await claimDueRecipeRuns({ root, now: nine })
  assert.equal(first.runs.length, 1)
  assert.equal(first.runs[0]?.schedule.id, 'morning')
  assert.equal((await claimDueRecipeRuns({ root, now: nine })).runs.length, 0)
  await recordRecipeRunStarted({
    root,
    recipeId: 'daily-standup',
    scheduleId: 'morning',
    conversationId: 'run-1',
    now: nine,
  })
  const { recipe } = await readRecipeDetail({
    root,
    id: 'daily-standup',
    conversations: [
      {
        id: 'run-1',
        typeId: 'recipe-agent',
        typeName: 'Recipe Agent',
        title: 'Daily standup · Wed 10 Mar',
        modelId: 'm',
        effort: 'medium',
        messageCount: 2,
        unread: true,
        createdAt: nine.toISOString(),
        updatedAt: nine.toISOString(),
      },
    ],
    now: nine,
  })
  assert.equal(recipe?.state, 'on')
  assert.equal(recipe?.runsIn30Days, 1)
  assert.equal(recipe?.neededYouIn30Days, 1)
  assert.equal(recipe?.runs[0]?.title, 'Daily standup · Wed 10 Mar')
  assert.equal(recipe?.schedules[0]?.paused, false)

  await setRecipeOn({ root, id: 'daily-standup', on: false })
  const thursday = new Date(2027, 2, 11, 9, 1)
  assert.equal((await claimDueRecipeRuns({ root, now: thursday })).runs.length, 0)
  assert.equal((await peekRecipeSchedules({ root, now: thursday })).active, false)

  await removeRecipe({ root, id: 'daily-standup' })
  const { state } = await readRecipeState({ root })
  assert.equal(state.recipes['daily-standup'], undefined)
  assert.equal(state.runs.length, 1)
})

test('a run missed while Agent Center was closed is recorded as skipped', async () => {
  const root = temporary()
  await addRecipe({ root, id: 'daily-standup', now: new Date(2027, 2, 9, 20, 0) })
  writeSchedules(root, 'daily-standup', weekdayNine)
  const evening = new Date(2027, 2, 10, 23, 0)
  const claimed = await claimDueRecipeRuns({ root, now: evening })
  assert.equal(claimed.runs.length, 0)
  assert.equal(claimed.skipped, 1)
  const { state } = await readRecipeState({ root })
  assert.equal(state.runs[0]?.outcome, 'skipped')
})

test('failed runs are recorded and surfaced in detail with a relative work folder', async () => {
  const root = temporary()
  const now = new Date(2027, 2, 10, 9, 0)
  await addRecipe({ root, id: 'daily-standup', now })
  await recordRecipeRunFailed({
    root,
    recipeId: 'daily-standup',
    scheduleId: 'morning',
    error: 'Provider offline',
    now,
  })
  const { recipe } = await readRecipeDetail({
    root,
    id: 'daily-standup',
    conversations: [],
    now,
  })
  assert.equal(recipe?.runs[0]?.outcome, 'failed')
  assert.equal(recipe?.runs[0]?.title, 'Failed: Provider offline')
  assert.equal(recipe?.workFolder, '.agent-center/recipe-work/daily-standup')
})

test('habitChanged flags edited project habits and formatNextRun handles past dates', async () => {
  const root = temporary()
  const initial = `---\nname: Focus\nicon: 🎯\ndescription: Stay focused.\n---\n\n## Habit\n\nFirst wording.\n`
  writeRecipe(root, 'focus', initial)
  await addRecipe({
    root,
    id: 'focus',
    seen: { name: 'Focus', habit: 'First wording.' },
  })
  await setRecipeOn({ root, id: 'focus', on: false })
  writeRecipe(root, 'focus', initial.replace('First wording.', 'Updated wording.'))
  const { recipes } = await listRecipeSummaries({ root, conversations: [] })
  const focus = recipes.find((recipe) => recipe.id === 'focus')
  assert.equal(focus?.habitChanged, true)

  const past = formatNextRun({
    at: new Date(2027, 2, 8, 9, 0).toISOString(),
    now: new Date(2027, 2, 10, 9, 0),
  }).text
  assert.match(past, /8/)
})

test('a habit switches on only with the wording the person saw, and reaches every agent', async () => {
  const root = temporary()
  const { recipes } = await listRecipes({ root })
  const habit = recipes.find((recipe) => recipe.id === 'show-a-few-options')!
  await assert.rejects(
    addRecipe({ root, id: habit.id, seen: { name: habit.name, habit: 'older words' } }),
    /wording/,
  )
  const added = await addRecipe({
    root,
    id: habit.id,
    seen: { name: habit.name, habit: habit.habit },
  })
  assert.equal(added.needsSetup, false)
  const { prompt } = await readRecipeHabits({ root })
  assert.ok(prompt?.includes('Show a few options:'))
  assert.ok(prompt?.includes(habit.habit!))
  await setRecipeOn({ root, id: habit.id, on: false })
  assert.equal((await readRecipeHabits({ root })).prompt, null)
  const stored = JSON.parse(
    readFileSync(join(root, '.agent-center', 'recipes.json'), 'utf8'),
  )
  assert.equal(stored.recipes['show-a-few-options'].on, false)
})

test('the setup brief points at the work folder and carries a built-in recipe', async () => {
  const { recipes } = await listRecipes({ root: temporary() })
  const standup = recipes.find((recipe) => recipe.id === 'daily-standup')!
  const { message } = recipeSetupBrief({
    recipe: standup,
    workFolder: '/p/.agent-center/recipe-work/daily-standup',
  })
  assert.ok(message.includes('/p/.agent-center/recipe-work/daily-standup'))
  assert.ok(message.includes('schedules.json'))
  assert.ok(message.includes('## Each run'))
})

test('conversations accept a recipe subject next to a post subject', () => {
  const base = {
    schemaVersion: 1,
    id: 'c-1',
    typeId: 'recipe-agent',
    typeName: 'Recipe Agent',
    systemPrompt: 'p',
    modelId: 'm',
    effort: 'medium',
    messages: [],
    createdAt: 'now',
    updatedAt: 'now',
  }
  assert.ok(
    agentConversationSchema.safeParse({
      ...base,
      subject: {
        kind: 'recipe',
        recipeId: 'daily-standup',
        purpose: 'run',
        scheduleId: 'morning',
      },
    }).success,
  )
  assert.ok(
    !agentConversationSchema.safeParse({
      ...base,
      subject: { kind: 'recipe', recipeId: '../x', purpose: 'run' },
    }).success,
  )
})

test('only Agent Center fires schedules unless the flag says otherwise', () => {
  assert.equal(recipeSchedulerEnabled({ build: 'everyday', env: {} }).enabled, true)
  assert.equal(recipeSchedulerEnabled({ build: 'dev', env: {} }).enabled, false)
  assert.equal(
    recipeSchedulerEnabled({ build: 'dev', env: { AGENT_CENTER_RECIPE_SCHEDULER: '1' } })
      .enabled,
    true,
  )
  assert.equal(
    recipeSchedulerEnabled({
      build: 'everyday',
      env: { AGENT_CENTER_RECIPE_SCHEDULER: '0' },
    }).enabled,
    false,
  )
})

test('the scheduler asks only projects with due runs to fire, with the host token', async () => {
  const calls: { url: string; token: string | null }[] = []
  const scheduler = createRecipeScheduler({
    projects: () => [
      { name: 'due', path: '/due', available: true },
      { name: 'quiet', path: '/quiet', available: true },
      { name: 'gone', path: '/gone', available: false },
    ],
    peek: async ({ root }) =>
      root === '/due'
        ? {
            due: true,
            active: true,
            next: { at: '2027-03-11T09:00:00.000Z', recipeName: 'Daily standup' },
          }
        : { due: false, active: false },
    serverFor: async (directory) => ({
      url: `http://server${directory}`,
      hostToken: 'secret',
    }),
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, token: new Headers(init.headers).get('x-agent-center-host') })
      return new Response('{"runs":[]}', { status: 200 })
    }) as typeof fetch,
    reportError: (error) => assert.fail(String(error)),
  })
  await scheduler.tick()
  assert.deepEqual(calls, [
    { url: 'http://server/due/api/recipes/scheduled-runs', token: 'secret' },
  ])
  assert.equal(scheduler.keepsRunning(), true)
  assert.equal(scheduler.status().next?.recipeName, 'Daily standup')
  assert.equal(scheduler.status().next?.projectName, 'due')
})

test('the scheduler reports per-run errors and refreshes next run after firing', async () => {
  const errors: string[] = []
  let peekCount = 0
  const scheduler = createRecipeScheduler({
    projects: () => [{ name: 'due', path: '/due', available: true }],
    peek: async () => {
      peekCount += 1
      return peekCount === 1
        ? {
            due: true,
            active: true,
            next: { at: '2027-03-10T09:00:00.000Z', recipeName: 'Daily standup' },
          }
        : {
            due: false,
            active: true,
            next: { at: '2027-03-11T09:00:00.000Z', recipeName: 'Daily standup' },
          }
    },
    serverFor: async () => ({ url: 'http://server/due', hostToken: 'secret' }),
    fetch: (async () =>
      new Response(
        JSON.stringify({ runs: [{ recipeId: 'daily-standup', error: 'boom' }] }),
        {
          status: 200,
        },
      )) as typeof fetch,
    reportError: (error) =>
      errors.push(error instanceof Error ? error.message : String(error)),
  })
  await scheduler.tick()
  assert.equal(peekCount, 2)
  assert.equal(scheduler.status().next?.at, '2027-03-11T09:00:00.000Z')
  assert.equal(errors.length, 1)
  assert.match(errors[0]!, /boom/)
})
