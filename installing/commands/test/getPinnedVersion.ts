import { expect, test } from '@jest/globals'

import { getPinnedVersion } from '../src/getPinnedVersion.js'

test('getPinnedVersion()', () => {
  expect(getPinnedVersion({ saveExact: true })).toBe('patch')
  expect(getPinnedVersion({ savePrefix: '' })).toBe('patch')
  expect(getPinnedVersion({ savePrefix: '~' })).toBe('minor')
  expect(getPinnedVersion({ savePrefix: '^' })).toBe('major')
})
