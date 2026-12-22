import assert from 'node:assert/strict'
import test from 'node:test'

import { firstChangedLine } from '../src/modules/sourceControl/lib/sourceControl/diffLine'

test('finds the first changed line in a unified diff', () => {
  const diff = [
    'diff --git a/MarketingHero.tsx b/MarketingHero.tsx',
    '--- a/MarketingHero.tsx',
    '+++ b/MarketingHero.tsx',
    '@@ -32,7 +32,7 @@',
    '     <GetStarted />',
    '   </Button>',
    '   <Button size="lg" variant="outlined" onPress={() => {}}>',
    '-    Learn more',
    '+    Learn more',
    '   </Button>',
  ].join('\n')
  assert.equal(firstChangedLine(diff), 35)
})

test('returns undefined when the diff has no hunk', () => {
  assert.equal(firstChangedLine('Binary files differ'), undefined)
})
