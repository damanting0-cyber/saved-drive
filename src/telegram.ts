import { InputMedia, TelegramClient, tl, type Message } from '@mtcute/web'
import {
  cleanName,
  formatCaption,
  kindFromMime,
  mimeOf,
  parseCaption,
  type Account,
  type Drive,
  type DriveItem,
  type TransferOptions, GoneError, RejectedError, PREVIEW_LINE } from './drive.ts'
import { makePreview } from './preview.ts'
import { videoFrame } from './frame.ts'

const STORAGE = 'saved-drive-session'
const CAPTION_LIMIT = 1024
const TEXT_LIMIT = 4096

export interface ApiKeys {
  apiId: number
  apiHash: string
}

export function createClient({ apiId, apiHash }: ApiKeys): TelegramClient {
  return new TelegramClient({
    apiId,
    apiHash,
    storage: STORAGE,
    // 무료 계정의 기본값은 받기 연결 2개라 느립니다. 3개로 늘립니다(나머지는 기본값).
    network: {
      connectionCount: (kind, dcId, premium) =>
        kind === 'main' ? 0
        : kind === 'download' ? (premium ? 8 : 3)
        : kind === 'downloadSmall' ? 2
        : premium || (dcId !== 2 && dcId !== 4) ? 8 : 4,
    },
  })
}

export function isRpc(e: unknown, code: tl.RpcError['text']): boolean {
  return tl.RpcError.is(e, code)
}

/** 이미 로그인된 세션이 있으면 드라이브를, 없으면 null */
export async function resume(client: TelegramClient): Promise<Drive | null> {
  try {
    return await openDrive(client)
  } catch (e) {
    if (tl.RpcError.is(e) && e.code === 401) return null
    throw e
  }
}

const PART = 512 * 1024 // 텔레그램이 한 번에 주는 가장 큰 조각

export async function openDrive(client: TelegramClient): Promise<Drive> {
  const me = await client.getMe()
  return new TelegramDrive(client, { name: me.displayName, premium: me.isPremium })
}

class TelegramDrive implements Drive {
  private messages = new Map<number, Message>()

  private client: TelegramClient
  readonly account: Account

  constructor(client: TelegramClient, account: Account) {
    this.client = client
    this.account = account
  }

  async list(
    onBatch: (items: DriveItem[]) => void,
    signal: AbortSignal,
    newerThan = 0,
    onWait?: (seconds: number) => void,
  ): Promise<void> {
    let batch: DriveItem[] = []
    const flush = () => {
      onBatch(batch)
      batch = []
    }
    let offset: { id: number; date: number } | undefined // 어디까지 받았는지
    for (;;) {
      try {
        for await (const msg of this.client.iterHistory('me', { minId: newerThan, offset })) {
          if (signal.aborted) return
          offset = { id: msg.id, date: Math.floor(msg.date.getTime() / 1000) }
          const item = this.toItem(msg)
          if (item) batch.push(item)
          if (batch.length >= 100) flush()
        }
        break
      } catch (e) {
        const { text, seconds } = e as { text?: unknown; seconds?: number }
        // 처음부터 다시 받으면 또 걸리므로, 기다렸다가 받던 데서 잇습니다.
        if (!onWait || !String(text).startsWith('FLOOD_WAIT') || !seconds || seconds > 600) throw e
        flush()
        for (let left = seconds + 1; left > 0; left--) {
          onWait(left)
          await new Promise((r) => setTimeout(r, 1000))
          if (signal.aborted) return
        }
      }
    }
    flush()
  }

  private toItem(msg: Message): DriveItem | null {
    const media = msg.media
    const meta = parseCaption(msg.text)
    if (media && msg.text === PREVIEW_LINE) return null // 미리보기용 메시지는 목록에 넣지 않습니다.
    const base = {
      id: msg.id,
      folder: meta.folder,
      note: meta.note,
      date: msg.date.getTime(),
      forwarded: msg.forward !== null,
      ...(meta.preview && { preview: meta.preview }),
      ...(meta.trashed && { trashed: true }),
      editable: true,
    }
    let item: DriveItem
    if (!media || media.type === 'webpage') {
      if (!msg.text) return null
      // 폴더 태그만 있는 글은 폴더 자체를 뜻합니다.
      if (meta.folder && !meta.note && !meta.name && !meta.trashed) {
        this.messages.set(msg.id, msg)
        return { ...base, kind: 'note', name: meta.folder, size: 0, mime: 'text/plain', marker: true }
      }
      const title = meta.name || meta.note.split('\n')[0].slice(0, 80) || '메모'
      item = { ...base, kind: 'note', name: title, size: new Blob([msg.text]).size, mime: 'text/plain' }
    } else if (media.type === 'photo') {
      item = { ...base, kind: 'image', name: meta.name || `사진_${msg.id}.jpg`, size: media.fileSize ?? 0, mime: 'image/jpeg' }
    } else if (
      media.type === 'document' ||
      media.type === 'video' ||
      media.type === 'audio' ||
      media.type === 'voice' ||
      media.type === 'sticker'
    ) {
      const fileName = 'fileName' in media ? media.fileName : null
      const fallback =
        media.type === 'voice' ? `음성_${msg.id}.ogg`
        : media.type === 'sticker' ? `스티커_${msg.id}.webp`
        : media.type === 'video' ? `영상_${msg.id}.mp4`
        : `파일_${msg.id}`
      const name = meta.name || fileName || fallback
      const kind = media.type === 'voice' ? 'audio' : media.type === 'sticker' ? 'image' : kindFromMime(media.mimeType, name)
      const editable = media.type !== 'sticker' && !(media.type === 'video' && media.isRound)
      item = { ...base, kind, name, size: media.fileSize ?? 0, mime: media.mimeType, editable }
    } else {
      return null // 위치·연락처·투표 등은 파일이 아니므로 건너뜀
    }
    this.messages.set(msg.id, msg)
    return item
  }

  private async message(item: DriveItem): Promise<Message> {
    // 저장해 둔 목록을 먼저 보여줄 때는 아직 받지 않은 메시지일 수 있습니다.
    return this.messages.get(item.id) ?? this.fetch(item.id)
  }

  private async fetch(id: number): Promise<Message> {
    const [msg] = await this.client.getMessages('me', [id])
    if (!msg) {
      this.messages.delete(id)
      throw new GoneError()
    }
    this.messages.set(id, msg)
    return msg
  }

  /**
   * 텔레그램의 파일 주소는 몇 시간이 지나면 만료됩니다.
   * 만료되면 메시지를 다시 받아 한 번 더 시도합니다.
   */
  private async withFreshFile<T>(item: DriveItem, run: (msg: Message) => Promise<T>): Promise<T> {
    try {
      return await run(await this.message(item))
    } catch (e) {
      if (!/^FILE_REFERENCE_/.test(String((e as { text?: unknown })?.text))) throw e
      return run(await this.fetch(item.id))
    }
  }

  private fileOf(msg: Message) {
    const media = msg.media
    switch (media?.type) {
      case 'photo':
      case 'document':
      case 'video':
      case 'audio':
      case 'voice':
      case 'sticker':
        return media
      default:
        return null
    }
  }

  async thumbnail(item: DriveItem, large = false): Promise<Blob | null> {
    return this.withFreshFile(item, async (msg) => {
      const file = this.fileOf(msg)
      // 사진은 긴 변 800px(x)까지 있고, '파일'로 올린 것은 320px(m)뿐입니다.
      const thumb = (large ? file?.getThumbnail('x') : null) ?? file?.getThumbnail('m') ?? file?.thumbnails.find((t) => !t.isVideo && t.type !== 'i' && t.type !== 'j')
      if (!thumb) return null
      const bytes = await this.client.downloadAsBuffer(thumb)
      return new Blob([bytes as BlobPart], { type: 'image/jpeg' })
    })
  }

  async head(item: DriveItem, bytes: number): Promise<Blob | null> {
    return this.withFreshFile(item, async (msg) => {
      const file = this.fileOf(msg)
      if (!file) return null
      const chunks: BlobPart[] = []
      // limit 은 1MB의 약수만 받아 주므로, 파일 크기를 여기까지라고 알려 앞부분만 받습니다.
      const fileSize = Math.min(bytes, item.size)
      for await (const chunk of this.client.downloadAsIterable(file, { fileSize })) chunks.push(chunk as BlobPart)
      return new Blob(chunks, { type: mimeOf(item.mime, item.name) })
    })
  }

  async createFolder(path: string): Promise<DriveItem> {
    const item = this.toItem(await this.client.sendText('me', formatCaption('', path, '')))
    if (!item) throw new Error('폴더를 만들지 못했습니다.')
    return item
  }

  async upload(file: File, folder: string, { onProgress, onPreview, signal }: TransferOptions): Promise<DriveItem> {
    // 원본 그대로 보관하려고 사진·영상도 모두 '파일'로 올립니다.
    // 형식을 모르는 파일은 라이브러리가 빈 형식으로 보내므로 미리 채웁니다.
    const source = file.type ? file : new File([file], file.name, { type: mimeOf('', file.name) })
    const preview = await this.uploadPreview(source, signal, onPreview)
    try {
      const caption = formatCaption('', folder, '', false, preview)
      const frame = source.type.startsWith('video/') ? await videoFrame(source) : null
      const thumb = frame ? new Uint8Array(await frame.arrayBuffer()) : undefined
      signal.throwIfAborted()
      const media = InputMedia.document(source, { fileName: file.name, caption, thumb })
      const msg = await this.client.sendMedia('me', media, { progressCallback: onProgress, abortSignal: signal })
      const item = this.toItem(msg)
      if (!item) throw new Error('업로드한 파일을 읽지 못했습니다.')
      return item
    } catch (e) {
      // 원본을 못 올렸으면 미리보기만 남지 않게 지웁니다.
      if (preview) await this.client.deleteMessagesById('me', [preview]).catch(() => {})
      throw e
    }
  }

  /** 미리보기를 먼저 올리고 그 메시지 번호를 돌려줍니다. 실패해도 원본은 올립니다. */
  private async uploadPreview(source: File, signal: AbortSignal, report?: (done: number, total: number) => void) {
    // 만드는 것이 앞 절반, 올리는 것이 뒤 절반
    const small = await makePreview(source, signal, (d, t) => report?.(d / 2, t))
    signal.throwIfAborted()
    if (!small) return undefined
    try {
      const media = InputMedia.document(small, { fileName: small.name, caption: PREVIEW_LINE })
      const msg = await this.client.sendMedia('me', media, {
        progressCallback: (d, t) => report?.((1 + d / (t || 1)) / 2, 1),
        abortSignal: signal,
      })
      report?.(1, 1)
      return msg.id
    } catch (e) {
      signal.throwIfAborted()
      return undefined
    }
  }

  async attachPreview(item: DriveItem, original: File): Promise<DriveItem | null> {
    const msg = await this.message(item)
    // 전달받은 것은 설명을 고치면 복사본이 생기므로 그대로 둡니다.
    if (msg.forward || parseCaption(msg.text).preview) return null
    const preview = await this.uploadPreview(original, new AbortController().signal)
    if (!preview) return null
    try {
      // 만드는 사이 옮겼을 수 있어 지금 설명을 다시 읽습니다.
      const fresh = await this.fetch(item.id)
      const old = parseCaption(fresh.text)
      const text = formatCaption(old.note, old.folder, old.name, old.trashed, preview)
      if (old.preview || text.length > CAPTION_LIMIT) throw new Error('붙이지 않음')
      const entities = fresh.entities.filter((e) => e.raw.offset + e.raw.length <= old.note.length).map((e) => e.raw)
      const next = await this.client.editMessage({ chatId: 'me', message: item.id, text: { text, entities } })
      this.messages.set(item.id, next)
      return this.toItem(next)
    } catch {
      await this.client.deleteMessagesById('me', [preview]).catch(() => {})
      return null
    }
  }

  async preview(item: DriveItem): Promise<Blob | null> {
    if (!item.preview) return null
    const [msg] = await this.client.getMessages('me', [item.preview])
    const file = msg && this.fileOf(msg)
    if (!file) return null
    const bytes = await this.client.downloadAsBuffer(file)
    const mime = 'mimeType' in file ? file.mimeType : 'image/jpeg'
    return new Blob([bytes as BlobPart], { type: mime })
  }

  /** start 부터 그 512KB 구간 끝까지. 영상을 필요한 부분만 받아 재생할 때 씁니다. */
  async range(item: DriveItem, start: number): Promise<Uint8Array> {
    const block = start - (start % PART)
    const end = Math.min(block + PART, item.size)
    return this.withFreshFile(item, async (msg) => {
      const file = this.fileOf(msg)
      if (!file) throw new Error('파일이 없는 메시지입니다.')
      const out = new Uint8Array(end - block)
      let done = 0
      for await (const chunk of this.client.downloadAsIterable(file, { offset: block, fileSize: end, partSize: 512 })) {
        out.set(chunk.subarray(0, out.length - done), done)
        done += Math.min(chunk.length, out.length - done)
      }
      return out.subarray(start - block, done)
    })
  }

  async download(item: DriveItem, sink: (chunk: Uint8Array) => Promise<void>, { onProgress, signal }: TransferOptions) {
    if (item.kind === 'note') {
      await sink(new TextEncoder().encode(item.note))
      return
    }
    let done = 0
    await this.withFreshFile(item, async (msg) => {
      const file = this.fileOf(msg)
      if (!file) throw new Error('파일이 없는 메시지입니다.')
      let pending = 0
      let wake: (() => void)[] = []
      const iterable = this.client.downloadAsIterable(file, {
        abortSignal: signal,
        partSize: 512, // 기본(128KB)보다 크게 받아야 빠릅니다.
        offset: done, // 중간에 주소가 만료되면 받은 데서부터 잇습니다.
        // 디스크 쓰기가 느리면 받기를 잠시 멈춰 메모리가 불지 않게 합니다.
        throttle: (size) => {
          pending += size
          if (pending < 16 * 1024 * 1024) return
          return new Promise<void>((r) => wake.push(r))
        },
      })
      for await (const chunk of iterable) {
        await sink(chunk)
        pending = Math.max(0, pending - chunk.length)
        wake.forEach((r) => r())
        wake = []
        done += chunk.length
        onProgress(done, item.size)
      }
      signal.throwIfAborted()
      if (file.type !== 'photo' && done < item.size) throw new Error('파일을 끝까지 받지 못했습니다. 다시 시도해 주세요.')
    })
  }

  async update(item: DriveItem, changes: { folder?: string; name?: string; trashed?: boolean }): Promise<DriveItem> {
    try {
      return await this.edit(item, changes)
    } catch (e) {
      if ((e as { text?: unknown })?.text !== 'MESSAGE_ID_INVALID') throw e
      // 연달아 고치면 잠깐 거절하기도 하고, 기억해 둔 내용이 낡았을 수도 있습니다.
      // 조금 쉬고 새로 받아(지워졌으면 GoneError) 한 번 더 해 봅니다.
      await new Promise((r) => setTimeout(r, 2000))
      await this.fetch(item.id)
      try {
        return await this.edit(item, changes)
      } catch (again) {
        if ((again as { text?: unknown })?.text !== 'MESSAGE_ID_INVALID') throw again
        throw new RejectedError()
      }
    }
  }

  private async edit(item: DriveItem, changes: { folder?: string; name?: string; trashed?: boolean }): Promise<DriveItem> {
    if (!item.editable) throw new Error('스티커와 원형 영상은 옮기거나 이름을 바꿀 수 없습니다.')
    const msg = await this.message(item)
    const old = parseCaption(msg.text)
    const folder = changes.folder ?? old.folder
    const name = changes.name === undefined ? old.name : cleanName(changes.name)
    const text = formatCaption(old.note, folder, name, changes.trashed ?? old.trashed, old.preview)
    // 바뀐 것이 없으면 텔레그램이 수정을 거절하므로 그대로 둡니다.
    if (text === msg.text) return item
    const isNote = this.fileOf(msg) === null
    if (text.length > (isNote ? TEXT_LIMIT : CAPTION_LIMIT)) {
      throw new Error('설명이 너무 길어 폴더·이름 정보를 덧붙일 수 없습니다.')
    }
    // 원래 설명에 있던 링크·굵게 같은 서식은 유지합니다.
    const entities = msg.entities
      .filter((e) => e.raw.offset + e.raw.length <= old.note.length)
      .map((e) => e.raw)
    const caption = { text, entities }

    let next: Message
    if (msg.forward) {
      // sendCopy는 글 메시지의 새 내용을 무시하므로 글은 직접 보냅니다.
      next = isNote
        ? await this.client.sendText('me', caption)
        : await this.withFreshFile(item, (message) => this.client.sendCopy({ toChatId: 'me', message, caption }))
      await this.client.deleteMessagesById('me', [msg.id])
      this.messages.delete(msg.id)
    } else {
      next = await this.client.editMessage({ chatId: 'me', message: msg.id, text: caption })
    }
    const result = this.toItem(next)
    if (!result) throw new Error('변경한 메시지를 읽지 못했습니다.')
    return result
  }

  async remove(items: DriveItem[]): Promise<void> {
    const ids = items.flatMap((i) => (i.preview ? [i.id, i.preview] : [i.id])) // 미리보기도 함께
    for (let i = 0; i < ids.length; i += 100) {
      await this.client.deleteMessagesById('me', ids.slice(i, i + 100))
    }
    ids.forEach((id) => this.messages.delete(id))
  }

  async logOut(): Promise<void> {
    try {
      await this.client.logOut()
    } catch (e) {
      // 다른 기기에서 이미 끊은 세션이면 이 브라우저만 정리하면 됩니다.
      if (!(tl.RpcError.is(e) && e.code === 401)) throw e
    }
    await this.client.destroy()
    indexedDB.deleteDatabase(STORAGE)
  }
}
