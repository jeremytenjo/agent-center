import assert from 'node:assert/strict'
import test from 'node:test'

test('favorites persist, deduplicate, and can be removed', async () => {
  const values = new Map<string, string>()
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    },
  })
  try {
    const favorites =
      await import('../src/modules/browser/lib/browserFavorites/browserFavorites')
    const entry = { url: 'https://example.com', title: 'Example', visitedAt: 1 }
    await favorites.setBrowserFavorite({ entry, favorite: true })
    await favorites.setBrowserFavorite({ entry, favorite: true })
    assert.equal(favorites.getBrowserFavoritesSnapshot().length, 1)
    assert.equal(favorites.getBrowserFavoritesSnapshot()[0]?.url, 'https://example.com/')
    assert.equal(
      JSON.parse(values.get('agent-center.browser-favorites') ?? '[]').length,
      1,
    )
    await favorites.setBrowserFavorite({ entry, favorite: false })
    assert.equal(favorites.getBrowserFavoritesSnapshot().length, 0)
    await favorites.setBrowserFavorite({
      entry: { ...entry, url: 'javascript:alert(1)' },
      favorite: true,
    })
    assert.equal(favorites.getBrowserFavoritesSnapshot().length, 0)
  } finally {
    Reflect.deleteProperty(globalThis, 'window')
  }
})
