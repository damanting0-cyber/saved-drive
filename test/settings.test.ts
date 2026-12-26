import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULTS, parseSettings } from '../src/settings.ts'

test('잘못 저장된 설정 값은 버린다', () => {
  assert.deepEqual(parseSettings('{'), DEFAULTS)
  assert.deepEqual(parseSettings('null'), DEFAULTS)
  assert.deepEqual(parseSettings('{"view":"x","motion":"no","sort":"size","extra":1}'), { ...DEFAULTS, sort: 'size' })
})
