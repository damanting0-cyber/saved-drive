import assert from 'node:assert/strict'
import { test } from 'node:test'
import { overLimit } from '../src/offline.ts'

test('사진 저장 한도를 넘으면 오래 안 본 것부터 지운다', () => {
  const entries = [
    { id: 1, size: 40, usedAt: 1 },
    { id: 2, size: 40, usedAt: 3 },
    { id: 3, size: 40, usedAt: 2 },
  ]
  assert.deepEqual(overLimit(entries, 100), [1])
  assert.deepEqual(overLimit(entries, 120), [])
})
