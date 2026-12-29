// 저장된 메시지를 파일 드라이브로 다루기 위한 공통 타입과 규칙.
// 폴더·이름은 캡션 맨 아래 줄에 적어 두므로, 별도 서버 없이 모든 기기에서 같게 보입니다.

export type Kind = 'image' | 'video' | 'audio' | 'document' | 'note'

/** 목록에는 있지만 텔레그램에서는 이미 지워진 메시지 */
export class GoneError extends Error {
  constructor() {
    super('텔레그램에서 이미 지워진 파일입니다.')
  }
}

/** 메시지는 있는데 텔레그램이 수정을 거절함. 그 파일만 건너뜁니다. */
export class RejectedError extends Error {
  constructor() {
    super('텔레그램이 수정을 거절했습니다.')
  }
}

export interface DriveItem {
  id: number
  kind: Kind
  name: string
  folder: string // '' 는 최상위
  note: string // 캡션 중 태그를 뺀 부분(메모는 본문)
  size: number
  date: number // ms
  mime: string
  forwarded: boolean // 전달받은 메시지는 수정 대신 복사본을 만듭니다
  editable: boolean // 스티커·원형 영상은 캡션을 달 수 없음
  preview?: number // 함께 올려 둔 가벼운 미리보기 메시지
  trashed?: boolean // 휴지통에 있음. 메시지는 남아 있어 되돌릴 수 있습니다.
  marker?: boolean // 빈 폴더를 다른 기기에도 보이게 하는 '📁 경로' 메시지. 파일이 아닙니다.
}

export interface Account {
  name: string
  premium: boolean
}

export interface TransferOptions {
  onProgress: (done: number, total: number) => void
  signal: AbortSignal
  /** 미리보기를 만들어 올리는 진행(원본과 따로) */
  onPreview?: (done: number, total: number) => void
}

export interface Drive {
  account: Account
  /** newerThan을 주면 그 메시지보다 새로운 것만 불러옵니다. */
  /** 영상을 조금씩 받아 재생할 때. 없으면 다 받아서 재생합니다. */
  range?(item: DriveItem, start: number): Promise<Uint8Array>
  /** 함께 올려 둔 가벼운 미리보기. 없으면 null */
  preview?(item: DriveItem): Promise<Blob | null>
  /** 미리보기가 없는 파일의 원본을 받았을 때 만들어 붙입니다. 붙이지 않았으면 null */
  attachPreview?(item: DriveItem, original: File, opts?: Partial<TransferOptions>): Promise<DriveItem | null>
  list(
    onBatch: (items: DriveItem[]) => void,
    signal: AbortSignal,
    newerThan?: number,
    onWait?: (seconds: number) => void, // 주면 요청 제한에 걸려도 기다렸다가 이어서 받습니다.
  ): Promise<void>
  /** large: 미리보기용으로 가장 쓸 만한 작은 이미지 */
  thumbnail(item: DriveItem, large?: boolean): Promise<Blob | null>
  /** 파일의 앞부분만 받습니다. 영상 썸네일을 만들 때 씁니다. */
  head(item: DriveItem, bytes: number): Promise<Blob | null>
  createFolder(path: string): Promise<DriveItem>
  upload(file: File, folder: string, opts: TransferOptions): Promise<DriveItem>
  download(item: DriveItem, sink: (chunk: Uint8Array) => Promise<void>, opts: TransferOptions): Promise<void>
  update(item: DriveItem, changes: { folder?: string; name?: string; trashed?: boolean }): Promise<DriveItem>
  remove(items: DriveItem[]): Promise<void>
  logOut(): Promise<void>
}

const FOLDER_TAG = '📁 '
const NAME_TAG = '📄 '

export function cleanFolder(path: string): string {
  return path
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p && p !== '.' && p !== '..')
    .join('/')
}

export function cleanName(name: string): string {
  return name.replace(/[\r\n/\\]+/g, ' ').trim()
}

const TRASH_LINE = '🗑 휴지통'
/** 미리보기 메시지의 설명. 원본의 설명에는 뒤에 그 메시지 번호를 붙입니다. 목록에는 안 보입니다. */
export const PREVIEW_LINE = '🔍 미리보기'

export function parseCaption(text: string): { note: string; folder: string; name: string; trashed?: boolean; preview?: number } {
  const lines = text.split('\n')
  let folder = ''
  let name = ''
  let trashed = false
  let preview = 0
  while (lines.length) {
    const last = lines[lines.length - 1]
    const linked = last.startsWith(`${PREVIEW_LINE} `) ? Number(last.slice(PREVIEW_LINE.length + 1)) : 0
    if (!trashed && last === TRASH_LINE) trashed = true
    else if (!preview && linked > 0) preview = linked
    else if (!folder && last.startsWith(FOLDER_TAG)) folder = cleanFolder(last.slice(FOLDER_TAG.length))
    else if (!name && last.startsWith(NAME_TAG)) name = cleanName(last.slice(NAME_TAG.length))
    else break
    lines.pop()
  }
  return { note: lines.join('\n'), folder, name, ...(trashed && { trashed }), ...(preview && { preview }) }
}

export function formatCaption(note: string, folder: string, name: string, trashed = false, preview?: number): string {
  const tags = []
  if (name) tags.push(NAME_TAG + name)
  if (folder) tags.push(FOLDER_TAG + folder)
  if (trashed) tags.push(TRASH_LINE)
  if (preview) tags.push(`${PREVIEW_LINE} ${preview}`)
  return [note, ...tags].filter(Boolean).join('\n')
}

export function kindFromMime(mime: string, fileName = ''): Kind {
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (/\.(jpe?g|png|gif|webp|heic)$/i.test(fileName)) return 'image'
  if (/\.(mp4|mov|mkv|webm|avi)$/i.test(fileName)) return 'video'
  if (/\.(mp3|m4a|flac|wav|ogg|opus)$/i.test(fileName)) return 'audio'
  return 'document'
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic',
  heif: 'image/heif', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg',
  pdf: 'application/pdf', txt: 'text/plain', zip: 'application/zip',
}

/** 종류를 모르는 파일은 확장자로 추정합니다(사파리는 형식이 맞아야 재생합니다). */
export function mimeOf(mime: string, name: string): string {
  if (mime && mime !== 'application/octet-stream') return mime
  return MIME[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'
}

const TEXT_FILE = /\.(txt|md|csv|tsv|json|log|xml|ya?ml|js|ts|py|java|kt|swift|c|cpp|h|cs|go|rs|rb|php|html?|css|sh|bat|ini|conf|toml|sql|srt|vtt)$/i

export type PreviewType = 'note' | 'image' | 'video' | 'audio' | 'pdf' | 'text'

/** 앱 안에서 어떻게 보여줄지. 못 보여주면 null */
export function previewType({ kind, mime, name }: Pick<DriveItem, 'kind' | 'mime' | 'name'>): PreviewType | null {
  if (kind === 'note') return 'note'
  if (mime === 'application/x-tgsticker') return null
  const type = mimeOf(mime, name)
  if (type === 'application/pdf' || /\.pdf$/i.test(name)) return 'pdf'
  if (type.startsWith('video/') && !/\.ts$/i.test(name)) return 'video'
  if (type.startsWith('audio/')) return 'audio'
  if (type.startsWith('image/')) return 'image'
  if (type.startsWith('text/') || TEXT_FILE.test(name)) return 'text'
  return kind === 'document' ? null : kind
}

/** 윈도우에서 만든 한글 파일(EUC-KR)도 깨지지 않게 읽습니다. */
export function decodeText(bytes: Uint8Array): string {
  try {
    // 잘라 읽으면 마지막 글자가 끊길 수 있어 stream으로 읽습니다.
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true })
  } catch {
    return new TextDecoder('euc-kr').decode(bytes)
  }
}

/** 이름을 바꿀 때 확장자를 빠뜨리면 원래 것을 붙입니다. */
export function keepExtension(name: string, old: string): string {
  const ext = /\.[a-z0-9]{1,8}$/i
  const lost = old.match(ext)?.[0]
  return lost && !ext.test(name) ? name + lost : name
}

/** 010으로 시작하는 번호를 국제 형식으로 바꿉니다. */
export function normalizePhone(input: string): string {
  const digits = input.replace(/[^\d+]/g, '')
  if (/^0[1-9]/.test(digits)) return `+82${digits.slice(1)}`
  return digits.replace(/^00/, '+').replace(/^\+?820/, '+82')
}

/** 현재 폴더 바로 아래의 하위 폴더 이름 */
export function childFolders(all: Iterable<string>, current: string): string[] {
  const prefix = current ? current + '/' : ''
  const out = new Set<string>()
  for (const f of all) {
    if (f && f !== current && f.startsWith(prefix)) out.add(f.slice(prefix.length).split('/')[0])
  }
  return [...out].sort((a, b) => a.localeCompare(b, 'ko'))
}

export function inFolder(folder: string, root: string): boolean {
  return !root || folder === root || folder.startsWith(root + '/')
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = bytes
  let i = -1
  do {
    v /= 1024
    i++
  } while (v >= 1024 && i < units.length - 1)
  return `${v < 10 || i >= 2 ? v.toFixed(1) : Math.round(v)} ${units[i]}`
}
