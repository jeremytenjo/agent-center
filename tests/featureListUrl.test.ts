import assert from 'node:assert/strict'
import test from 'node:test'

import {
  readFeatureListFilters,
  writeFeatureListFilters,
} from '../src/utils/navigation/agentFeatureUrl/agentFeatureUrl'

const installWindow = (hash: string) => {
  const state = { hash, replaces: 0 }
  const location = {
    get hash() {
      return state.hash
    },
    set hash(value: string) {
      state.hash = value
    },
  }
  const history = {
    replaceState: (_data: unknown, _title: string, next: string) => {
      state.hash = next
      state.replaces += 1
    },
  }
  Object.defineProperty(globalThis, 'window', {
    value: { location, history },
    configurable: true,
    writable: true,
  })
  return state
}

test('reads saved search and filter values from the hash', () => {
  installWindow('#/features?q=archive&status=archived&approval=approved')
  assert.deepEqual(readFeatureListFilters(), {
    search: 'archive',
    status: 'archived',
    approval: 'approved',
  })
  installWindow('#/features')
  assert.deepEqual(readFeatureListFilters(), {
    search: '',
    status: 'all',
    approval: 'all',
  })
})

test('writes filters into the hash and drops the defaults', () => {
  const state = installWindow('#/features?conversation=abc')
  writeFeatureListFilters({
    filters: { search: 'notify', status: 'completed', approval: 'all' },
    replace: true,
  })
  assert.equal(state.hash, '#/features?conversation=abc&q=notify&status=completed')
  assert.equal(state.replaces, 1)
  writeFeatureListFilters({
    filters: { search: '', status: 'all', approval: 'all' },
    replace: true,
  })
  assert.equal(state.hash, '#/features?conversation=abc')
  installWindow('#/features?q=%20%20&status=all&approval=all')
  writeFeatureListFilters({
    filters: { search: '   ', status: 'all', approval: 'all' },
    replace: true,
  })
  assert.equal(globalThis.window.location.hash, '#/features')
})
