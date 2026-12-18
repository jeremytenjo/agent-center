import assert from 'node:assert/strict'
import test from 'node:test'

import { buildPublishMessage } from '../src/modules/content/ui/ContentStudio/utils/buildPublishMessage/buildPublishMessage'

type Account = Parameters<typeof buildPublishMessage>[0]['accounts'][number]

const account = (
  props: Partial<Account> & Pick<Account, 'id' | 'destination'>,
): Account => ({
  externalId: props.id,
  displayName: props.id,
  permissions: [],
  capabilities: [],
  checkedAt: 0,
  connected: true,
  ...props,
})

const x = account({
  id: 'x-account',
  destination: 'x',
  username: 'jeremy_tenjo',
  mode: 'browser',
})
const portfolio = account({
  id: 'portfolio-account',
  destination: 'portfolio',
  displayName: 'www.example.com',
  profileUrl: 'https://www.example.com',
  path: '/Users/me/Dev/example.com',
  mode: 'local',
})
const post = { title: 'Project Wheel', path: 'content/posts/project-wheel/index.md' }

test('the publish message lists social accounts for computer use', () => {
  const { message } = buildPublishMessage({ ...post, accounts: [x, x] })
  assert.match(message, /^Publish the post "Project Wheel" .* using computer use\./)
  assert.equal(message.match(/- x: @jeremy_tenjo/g)?.length, 1)
  assert.doesNotMatch(message, /portfolio/)
})

test('the publish message sends a portfolio-only post to the repository with its media and publication rules', () => {
  const { message } = buildPublishMessage({ ...post, accounts: [portfolio] })
  assert.doesNotMatch(message, /computer use|social accounts|signed-in browser/)
  assert.match(message, /portfolio website https:\/\/www\.example\.com/)
  assert.match(message, /repository is at \/Users\/me\/Dev\/example\.com/)
  assert.match(message, /Do not commit videos: upload them to the media host/)
  assert.match(message, /pick the closest one/)
  assert.match(message, /`destination: portfolio`, `status: published`/)
  assert.match(message, /`verification: verified`/)
})

test('the publish message covers social accounts and the portfolio together', () => {
  const { message } = buildPublishMessage({
    ...post,
    accounts: [x, portfolio, { ...portfolio, id: 'old', connected: false }],
  })
  assert.match(message, /using computer use/)
  assert.match(message, /Connected social accounts:\n- x: @jeremy_tenjo/)
  assert.doesNotMatch(message, /- portfolio:/)
  assert.equal(message.match(/Also publish it to the portfolio website/g)?.length, 1)
})
