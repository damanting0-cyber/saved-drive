import { createMeter } from '../src/speed.ts'
import { explain, retryDelay } from '../src/errors.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { childFolders, cleanFolder, formatCaption, inFolder, keepExtension, kindFromMime, mimeOf, previewType, decodeText, normalizePhone, parseCaption } from '../src/drive.ts'

test('캡션에 적은 폴더와 이름을 그대로 읽는다', () => {
  const text = formatCaption('원래 설명\n둘째 줄', '사진/여행', '바다.jpg')
  assert.deepEqual(parseCaption(text), { note: '원래 설명\n둘째 줄', folder: '사진/여행', name: '바다.jpg' })
})

test('태그가 없는 캡션은 설명으로 남는다', () => {
  assert.deepEqual(parseCaption('📁 로 시작하지만\n마지막 줄은 아님'), {
    note: '📁 로 시작하지만\n마지막 줄은 아님', folder: '', name: '',
  })
})

test('폴더를 비우면 태그가 사라진다', () => {
  assert.equal(formatCaption('설명', '', ''), '설명')
})

test('폴더 경로를 정리한다', () => {
  assert.equal(cleanFolder(' /사진//../여행/ '), '사진/여행')
})

test('하위 폴더와 포함 관계', () => {
  assert.deepEqual(childFolders(['a/b/c', 'a/d', 'ab', ''], 'a'), ['b', 'd'])
  assert.equal(inFolder('ab', 'a'), false)
  assert.equal(inFolder('a/b', 'a'), true)
})

test('파일 종류를 추정한다', () => {
  assert.equal(kindFromMime('application/octet-stream', 'x.MKV'), 'video')
  assert.equal(kindFromMime('application/pdf', 'x.pdf'), 'document')
})

test('한국 번호를 국제 형식으로 바꾼다', () => {
  for (const input of ['010-1234-5678', '+82 10 1234 5678', '+82 010-1234-5678', '821012345678']) {
    assert.equal(normalizePhone(input).replace(/^\+/, ''), '821012345678', input)
  }
  assert.equal(normalizePhone('+1 (555) 010-9999'), '+15550109999')
})

test('이름을 바꿀 때 확장자를 지킨다', () => {
  assert.equal(keepExtension('바다', 'IMG_1.jpg'), '바다.jpg')
  assert.equal(keepExtension('바다.png', 'IMG_1.jpg'), '바다.png')
  assert.equal(keepExtension('메모', '확장자없음'), '메모')
})

test('형식을 모르면 확장자로 추정한다', () => {
  assert.equal(mimeOf('', 'a.MP4'), 'video/mp4')
  assert.equal(mimeOf('image/png', 'a.mp4'), 'image/png')
  assert.equal(mimeOf('', 'a'), 'application/octet-stream')
})

test('미리보기 방식을 형식과 확장자로 고른다', () => {
  const of = (mime: string, name: string, kind: 'image' | 'video' | 'document' = 'document') => previewType({ kind, mime, name })
  assert.equal(of('application/octet-stream', 'a.PDF'), 'pdf')
  assert.equal(of('video/webm', '스티커.webp', 'image'), 'video')
  assert.equal(of('application/octet-stream', 'a.heic'), 'image')
  assert.equal(of('', 'a.csv'), 'text')
  assert.equal(of('application/x-tgsticker', 'a.tgs', 'image'), null)
  assert.equal(of('application/zip', 'a.zip'), null)
})

test('UTF-8과 EUC-KR 글자 파일을 읽는다', () => {
  assert.equal(decodeText(new TextEncoder().encode('한글')), '한글')
  assert.equal(decodeText(new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb])), '한글')
})

test('자동 재시도는 요청 제한 시간이 지난 뒤', () => {
  assert.equal(retryDelay(new Error('끊김')), 60_000)
  assert.ok(retryDelay({ text: 'FLOOD_WAIT_%d', seconds: 300 }) >= 300_000)
})

test('요청 제한 문구는 남은 시간을 보여준다', () => {
  const error = { text: 'FLOOD_WAIT_%d', seconds: 75 }
  assert.match(explain(error), /1분 15초/)
  assert.match(explain({ text: 'FLOOD_WAIT_%d', seconds: 5 }), /5초/)
})

test('휴지통 표시는 캡션에 남고 되돌리면 사라진다', () => {
  const text = formatCaption('설명', '업무', 'a.pdf', true)
  assert.deepEqual(parseCaption(text), { note: '설명', folder: '업무', name: 'a.pdf', trashed: true })
  assert.equal(formatCaption('설명', '업무', 'a.pdf', false), '설명\n📄 a.pdf\n📁 업무')
})

test('속도와 남은 시간은 최근 흐름으로 계산한다', () => {
  let time = 0
  const meter = createMeter(() => time)
  assert.equal(meter(0, 100), null)
  time = 2000
  assert.deepEqual(meter(20, 100), { rate: 10, remaining: '8초' })
  time = 12000
  meter(30, 100)
  time = 14000
  assert.equal(meter(50, 100)!.rate > 2, true)
})

test('미리보기 번호는 폴더를 바꿔도 남는다', () => {
  const text = formatCaption('설명', '업무', '', false, 42)
  assert.deepEqual(parseCaption(text), { note: '설명', folder: '업무', name: '', preview: 42 })
})
