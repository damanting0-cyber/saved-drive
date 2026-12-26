import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keyboardInset } from '../src/keyboard.ts'
import { DEFAULTS, parseSettings } from '../src/settings.ts'

test('잘못 저장된 설정 값은 버린다', () => {
  assert.deepEqual(parseSettings('{'), DEFAULTS)
  assert.deepEqual(parseSettings('null'), DEFAULTS)
  assert.deepEqual(parseSettings('{"view":"x","motion":"no","sort":"size","extra":1}'), { ...DEFAULTS, sort: 'size' })
})

test('키보드가 가린 높이만 센다', () => {
  assert.equal(keyboardInset(800, 480, 0, 1), 320)
  assert.equal(keyboardInset(800, 480, 120, 1), 200)
  assert.equal(keyboardInset(800, 740, 0, 1), 0) // 주소창
  assert.equal(keyboardInset(800, 400, 0, 2), 0) // 확대
})
