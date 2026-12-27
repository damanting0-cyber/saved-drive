import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openDrive } from '../src/telegram.ts'
import { GoneError, type DriveItem } from '../src/drive.ts'

// 텔레그램에 접속하지 않고, 어떤 요청을 보내는지만 확인합니다.
async function setup(message: Record<string, unknown>) {
  const calls: [string, ...unknown[]][] = []
  const msg = { id: 7, text: '', entities: [], media: null, forward: null, date: new Date(0), ...message }
  const reply = (name: string, text: string) => ({ ...msg, id: name === 'editMessage' ? 7 : 8, text, forward: null })
  const client = {
    getMe: async () => ({ displayName: 'x', isPremium: false }),
    async *iterHistory() {
      yield msg
    },
    editMessage: async (p: { text: { text: string } }) => (calls.push(['editMessage', p]), reply('editMessage', p.text.text)),
    sendText: async (_: string, c: string | { text: string }) => {
      const text = typeof c === 'string' ? c : c.text
      calls.push(['sendText', text])
      return reply('sendText', text)
    },
    sendCopy: async (p: { caption: { text: string } }) => (calls.push(['sendCopy', p.caption.text]), reply('sendCopy', p.caption.text)),
    deleteMessagesById: async (_: string, ids: number[]) => void calls.push(['delete', ids]),
  }
  const drive = await openDrive(client as never)
  let item!: DriveItem
  await drive.list((batch) => (item = batch[0]), new AbortController().signal)
  return { drive, item, calls }
}

const file = { type: 'document', fileName: 'a.pdf', fileSize: 1, mimeType: 'application/pdf' }

test('내 파일은 캡션만 수정한다', async () => {
  const { drive, item, calls } = await setup({ media: file, text: '설명' })
  const next = await drive.update(item, { folder: '업무' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'editMessage')
  assert.equal(next.folder, '업무')
})

test('전달받은 글은 폴더 정보를 담아 새로 보낸 뒤 원본을 지운다', async () => {
  const { drive, item, calls } = await setup({ text: '메모', forward: {} })
  const next = await drive.update(item, { folder: '업무' })
  assert.deepEqual(calls, [['sendText', '메모\n📁 업무'], ['delete', [7]]])
  assert.equal(next.folder, '업무')
})

test('전달받은 파일은 복사한 뒤 원본을 지운다', async () => {
  const { drive, item, calls } = await setup({ media: file, forward: {} })
  await drive.update(item, { folder: '업무' })
  assert.deepEqual(calls, [['sendCopy', '📁 업무'], ['delete', [7]]])
})

test('바뀐 것이 없으면 아무 요청도 보내지 않는다', async () => {
  const { drive, item, calls } = await setup({ media: file, text: '📁 업무', forward: {} })
  await drive.update(item, { folder: '업무' })
  assert.deepEqual(calls, [])
})

test('파일 주소가 만료되면 메시지를 다시 받아 받던 데서 잇는다', async () => {
  const { item } = await setup({ media: { ...file, fileSize: 8192 } })
  const offsets: number[] = []
  let renewed = 0
  const msg = { id: 7, text: '', entities: [], media: { ...file, fileSize: 8192 }, forward: null, date: new Date(0) }
  const drive = await openDrive({
    getMe: async () => ({ displayName: 'x', isPremium: false }),
    async *iterHistory() {
      yield msg
    },
    getMessages: async () => (renewed++, [msg]),
    async *downloadAsIterable(_: unknown, { offset }: { offset: number }) {
      offsets.push(offset)
      yield new Uint8Array(4096)
      if (!renewed) throw Object.assign(new Error('expired'), { text: 'FILE_REFERENCE_EXPIRED' })
    },
  } as never)
  await drive.list(() => {}, new AbortController().signal)
  let size = 0
  await drive.download(item, async (c) => void (size += c.length), { onProgress() {}, signal: new AbortController().signal })
  assert.deepEqual([offsets, renewed, size], [[0, 4096], 1, 8192])
})

test('메모를 내려받을 때 폴더 태그는 빼고 저장한다', async () => {
  const { drive, item } = await setup({ text: '본문\n📁 업무' })
  let text = ''
  await drive.download(item, async (c) => void (text += new TextDecoder().decode(c)), { onProgress() {}, signal: new AbortController().signal })
  assert.equal(text, '본문')
})

test('폴더 태그만 있는 글은 폴더 표시로 읽는다', async () => {
  const { item } = await setup({ text: '📁 업무/계약' })
  assert.deepEqual([item.marker, item.folder], [true, '업무/계약'])
})

test('새 폴더는 텔레그램에 남긴다', async () => {
  const { drive, calls } = await setup({ text: '메모' })
  const marker = await drive.createFolder('여행')
  assert.deepEqual(calls, [['sendText', '📁 여행']])
  assert.equal(marker.marker, true)
})

test('요청 제한에 걸리면 기다렸다가 받던 데서 잇는다', async () => {
  const offsets: unknown[] = []
  const at = (id: number) => ({ id, text: `메모 ${id}`, entities: [], media: null, forward: null, date: new Date(id * 1000) })
  const client = {
    getMe: async () => ({ displayName: 'x', isPremium: false }),
    async *iterHistory(_: string, { offset }: { offset?: { id: number } }) {
      offsets.push(offset)
      if (offsets.length > 1) return void (yield at(1))
      yield at(2)
      throw { text: 'FLOOD_WAIT_%d', seconds: 1 }
    },
  }
  const drive = await openDrive(client as never)
  const ids: number[] = []
  const waits: number[] = []
  await drive.list((b) => ids.push(...b.map((i) => i.id)), new AbortController().signal, 0, (s) => waits.push(s))
  assert.deepEqual(ids, [2, 1])
  assert.deepEqual(offsets, [undefined, { id: 2, date: 2 }])
  assert.deepEqual(waits, [2, 1])
})

test('텔레그램에 없는 메시지는 GoneError', async () => {
  const gone = async () => {
    throw { text: 'MESSAGE_ID_INVALID' }
  }
  const client = {
    getMe: async () => ({ displayName: 'x', isPremium: false }),
    async *iterHistory() {
      yield { id: 7, text: '메모', entities: [], media: null, forward: null, date: new Date(0) }
    },
    editMessage: gone,
    getMessages: async () => [null],
  }
  const drive = await openDrive(client as never)
  let item!: DriveItem
  await drive.list((b) => (item = b[0]), new AbortController().signal)
  await assert.rejects(drive.update(item, { folder: '업무' }), GoneError)
})

test('잠깐 거절당하면 쉬었다가 다시 고친다', async () => {
  let tries = 0
  const msg = { id: 7, text: '메모', entities: [], media: null, forward: null, date: new Date(0) }
  const client = {
    getMe: async () => ({ displayName: 'x', isPremium: false }),
    async *iterHistory() {
      yield msg
    },
    getMessages: async () => [msg],
    editMessage: async (p: { text: { text: string } }) => {
      if (++tries === 1) throw { text: 'MESSAGE_ID_INVALID' }
      return { ...msg, text: p.text.text }
    },
  }
  const drive = await openDrive(client as never)
  let item!: DriveItem
  await drive.list((b) => (item = b[0]), new AbortController().signal)
  assert.equal((await drive.update(item, { folder: '업무' })).folder, '업무')
  assert.equal(tries, 2)
})

test('영상 조각은 512KB 구간 안에서 요청한 곳부터 돌려준다', async () => {
  const MB = 1024 * 1024
  const asked: unknown[] = []
  const media = { type: 'video', fileName: 'a.mp4', fileSize: 2 * MB + 10, mimeType: 'video/mp4', isRound: false }
  const msg = { id: 7, text: '', entities: [], media, forward: null, date: new Date(0) }
  const client = {
    getMe: async () => ({ displayName: 'x', isPremium: false }),
    async *iterHistory() {
      yield msg
    },
    async *downloadAsIterable(_: unknown, p: { offset: number; fileSize: number }) {
      asked.push([p.offset, p.fileSize])
      for (let at = p.offset; at < p.fileSize; at += 512 * 1024)
        yield new Uint8Array(Math.min(512 * 1024, p.fileSize - at)).fill(at / (512 * 1024))
    },
  }
  const drive = await openDrive(client as never)
  let item!: DriveItem
  await drive.list((b) => (item = b[0]), new AbortController().signal)
  const piece = await drive.range!(item, MB + 600 * 1024)
  assert.equal(piece.length, 2 * MB - (MB + 600 * 1024))
  assert.equal(piece[0], 3)
  assert.equal((await drive.range!(item, 2 * MB)).length, 10)
  assert.deepEqual(asked, [[1.5 * MB, 2 * MB], [2 * MB, 2 * MB + 10]])
})

test('미리보기 메시지는 목록에 없고, 원본을 지우면 함께 지운다', async () => {
  const media = { type: 'document', fileName: 'a.jpg', fileSize: 1, mimeType: 'image/jpeg' }
  const deleted: number[][] = []
  const client = {
    getMe: async () => ({ displayName: 'x', isPremium: false }),
    async *iterHistory() {
      yield { id: 9, text: '🔍 미리보기 8', entities: [], media, forward: null, date: new Date(0) }
      yield { id: 8, text: '🔍 미리보기', entities: [], media, forward: null, date: new Date(0) }
    },
    deleteMessagesById: async (_: string, ids: number[]) => void deleted.push(ids),
  }
  const drive = await openDrive(client as never)
  const items: DriveItem[] = []
  await drive.list((b) => items.push(...b), new AbortController().signal)
  assert.deepEqual(items.map((i) => [i.id, i.preview]), [[9, 8]])
  await drive.remove(items)
  assert.deepEqual(deleted, [[9, 8]])
})
