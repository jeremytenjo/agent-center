import assert from 'node:assert/strict'
import test from 'node:test'
import {
  includeMainPreviewFavorite,
  mainPreviewFavorite,
} from '../src/pages/WorkspacePage/utils/mainPreviewFavorite'

test('the current main preview is always first and does not duplicate saved favorites', () => {
  const main = mainPreviewFavorite({
    url: 'http://127.0.0.1:8081',
    title: 'Example · Main',
  }).favorite
  const saved = [
    { url: 'http://127.0.0.1:8081/', title: 'Old', visitedAt: 1 },
    { url: 'https://example.com/', title: 'Example', visitedAt: 2 },
  ]
  assert.deepEqual(
    includeMainPreviewFavorite({ favorites: saved, main }).favorites.map(
      (item) => item.title,
    ),
    ['Example · Main', 'Example'],
  )
  const other = mainPreviewFavorite({
    url: 'http://127.0.0.1:3000',
    title: 'Other · Main',
  }).favorite
  assert.equal(
    includeMainPreviewFavorite({ favorites: [], main: other }).favorites[0]?.url,
    'http://127.0.0.1:3000/',
  )
  assert.equal(
    mainPreviewFavorite({ url: 'javascript:alert(1)', title: 'Invalid' }).favorite,
    null,
  )
})

test('favorites use page title and favicon from browser history', () => {
  const main = mainPreviewFavorite({
    url: 'http://127.0.0.1:8081',
    title: 'Project · Main',
  }).favorite
  const history = [
    {
      url: 'http://127.0.0.1:8081/',
      title: 'Mail on the web',
      favicon: 'http://127.0.0.1:8081/icon.png',
      visitedAt: 1,
    },
  ]
  const favorite = includeMainPreviewFavorite({ favorites: [], main, history })
    .favorites[0]
  assert.equal(favorite?.title, 'Mail on the web')
  assert.equal(favorite?.favicon, 'http://127.0.0.1:8081/icon.png')
  assert.equal(
    includeMainPreviewFavorite({
      favorites: [],
      main,
      history: [{ ...history[0]!, title: '127.0.0.1' }],
    }).favorites[0]?.title,
    'Project · Main',
  )
})
