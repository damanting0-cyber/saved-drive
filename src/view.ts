import { PREVIEW_PHOTO_OVER, PREVIEW_VIDEO_OVER } from './preview.ts'
import { canStream, quiet, serveStreams, streamUrl } from './stream.ts'
import { drag, type DragStart } from './drag.ts'
import { ask, h, toast } from './dom.ts'
import {
  childFolders,
  cleanFolder,
  formatSize,
  inFolder,
  decodeText,
  keepExtension,
  previewType,
  mimeOf,
  type Drive,
  type DriveItem,
  type Kind, GoneError, RejectedError } from './drive.ts'
import { isDark, videoFrame, shrink } from './frame.ts'
import { pickFolder } from './picker.ts'
import { watchBack } from './back.ts'
import { explain, retryDelay, showError } from './errors.ts'
import {
  clearOfflineData,
  loadPhoto,
  loadThumb,
  OFFLINE_MESSAGE,
  removePhoto,
  removeThumb,
  savePhoto,
  saveSnapshot,
  saveThumb,
} from './offline.ts'
import { chooseTarget, savesByShare, share, shareable, toBlob } from './save.ts'
import { applySettings, loadSettings, type Settings } from './settings.ts'
import { createTransfers } from './transfers.ts'
import { openDialog, fadeEdges, longPressSelect, popover, popupMenu, scrollFade, segmented, toggle } from './ui.ts'

const KINDS: Record<Kind, { label: string; badge: string }> = {
  image: { label: '사진', badge: '사진' },
  video: { label: '영상', badge: '영상' },
  audio: { label: '음악·음성', badge: '음성' },
  document: { label: '문서·기타', badge: '파일' },
  note: { label: '메모', badge: '메모' },
}
const PAGE = 200
const FULL_SYNC_EVERY = 30 * 60_000
const FULL_SYNCED = 'saved-drive-full-sync' // 마지막으로 전체 목록을 받은 시각
// 미리보기는 파일 전체를 메모리에 올리므로 크기를 제한합니다.
const PREVIEW_LIMITS = { image: 200, video: 300, audio: 200, pdf: 100, text: 5 }
const STREAM_OVER = 20 * 1024 * 1024 // 이보다 큰 영상은 다 받지 않고 재생하면서 받습니다.
const HEAD_BYTES = 3 * 1024 * 1024 // 썸네일 없는 영상에서 장면을 뽑으려고 받는 앞부분
const QUICK_SKIP = 500 * 1024 // 이보다 작은 사진은 바로 원본을 엽니다.
const TEXT_SHOWN = 300_000 // 글자 파일에서 보여줄 바이트
const SORTS: [Settings['sort'], string, string][] = [
  ['date', '최신순', '오래된순'],
  ['name', '이름순', '이름 거꾸로'],
  ['size', '큰 파일순', '작은 파일순'],
]
const SEARCH = 'M15.5 14h-.8l-.3-.3a6.5 6.5 0 1 0-.7.7l.3.3v.8l5 5 1.5-1.5-5-5zm-6 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z'
const BACK = 'M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z'
const CLOSE = 'M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4l5.6 5.6L5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6z'
const DOWNLOAD = 'M5 20h14v-2H5zM19 9h-4V3H9v6H5l7 7z'
const MOVE = 'M20 6h-8l-2-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2zm-6 12v-3h-4v-4h4V8l5 5z'
const RENAME = 'M3 17.25V21h3.75L17.8 9.94l-3.75-3.75zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75z'
const ALL = 'M18 7l-1.4-1.4-6.3 6.3 1.4 1.4zm4.2-1.4L11.7 16.2 7.5 12l-1.4 1.4 5.6 5.6 12-12zM.4 13.4 6 19l1.4-1.4L1.8 12z'
const TRASH = 'M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z'
const SORT = 'M3 6h11v2H3zm0 5h8v2H3zm0 5h5v2H3zM17 4h2v12.2l2.3-2.3 1.4 1.4L18 20l-4.7-4.7 1.4-1.4 2.3 2.3z'
const LIST = 'M3 5h3v3H3zm5 .5h13v2H8zM3 10.5h3v3H3zm5 .5h13v2H8zM3 16h3v3H3zm5 .5h13v2H8z'
const GRID = 'M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z'
const GEAR = 'M19.4 13a7.8 7.8 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.8 7.8 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.4zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z'

const FLAT = 'M12 3 2 8l10 5 10-5zm-7.6 9L2 13.200 12 18.200 22 13.200 19.600 12 12 15.800zm0 5L2 18.200 12 23.200 22 18.200 19.600 17 12 20.800z'

function icon(path: string): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', '1 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const shape = document.createElementNS(NS, 'path')
  shape.setAttribute('d', path)
  shape.setAttribute('fill-rule', 'evenodd')
  svg.append(shape)
  return svg
}

/** 탭이 달린 뒤판과 앞판을 한 그림으로 그린 폴더 */
function folderIcon(): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', '0 0 48 40')
  svg.setAttribute('aria-hidden', 'true')
  for (const [part, d] of [
    ['back', 'M2 7a5 5 0 0 1 5-5h10.3a4 4 0 0 1 2.9 1.25L23 6.2h18a5 5 0 0 1 5 5V33a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5z'],
    ['front', 'M2 17a5 5 0 0 1 5-5h34a5 5 0 0 1 5 5v16a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5z'],
  ]) {
    const path = document.createElementNS(NS, 'path')
    path.setAttribute('class', part)
    path.setAttribute('d', d)
    svg.append(path)
  }
  return svg
}

export function showDrive(
  root: HTMLElement,
  drive: Drive,
  isDemo: boolean,
  startFolder: string,
  onFolder: (folder: string) => void,
  cached: DriveItem[] = [], // 연결하기 전에 먼저 보여줄 저장해 둔 목록,
) {
  const items = new Map<number, DriveItem>()
  for (const item of cached) items.set(item.id, item)
  const selected = new Set<number>()
  const selectedFolders = new Set<string>() // 전체 경로
  const clearSelection = () => (selected.clear(), selectedFolders.clear())
  const thumbs = new Map<number, string>()
  // 예전 버전이 이 브라우저에만 저장한 빈 폴더. 처음 불러온 뒤 텔레그램으로 옮깁니다.
  const DRAFTS = 'saved-drive-folders'
  let folder = startFolder
  let query = ''
  let kind: Kind | null = null
  const settings = loadSettings()
  // 폴더 이동·보기 전환처럼 내용이 바뀌는 순간에만 목록을 움직입니다.
  let entering = true
  let limit = PAGE
  let loading = new AbortController()
  let busy = false
  let changing = false // 이동·이름 변경 중에는 목록을 새로 불러오지 않습니다.
  // 저장해 둔 목록을 보는 중이면 읽기 전용입니다.
  const offlineSince = (drive as { offlineSince?: number }).offlineSince
  const offline = offlineSince !== undefined
  let loaded = false
  // 목록을 끝까지 못 받았으면 잠시 뒤 알아서 다시 받습니다.
  let loadFailed = false
  let retryAt = 0
  let retryTimer = 0
  let waitUntil = 0 // 요청 제한으로 동기화를 잠시 멈춘 동안
  let saveTimer = 0
  let syncedAt = 0
  let fullSyncedAt = 0

  const transfers = createTransfers()
  // 옮기기·지우기는 화면을 막지 않으므로, 겹치면 순서대로 합니다.
  let edits: Promise<unknown> = Promise.resolve()
  let pendingEdits = 0
  function serial<T>(run: () => Promise<T>): Promise<T> {
    if (pendingEdits++) toast('앞 작업이 끝난 뒤 이어서 합니다.')
    const next = edits.then(run).finally(() => pendingEdits--)
    edits = next.catch(() => {})
    return next
  }
  /** 기다리는 사이 바뀌었을 수 있어 지금 목록의 것으로 */
  const current = (chosen: DriveItem[]) => chosen.map((i) => items.get(i.id)).filter((i): i is DriveItem => !!i)

  const live = () => [...items.values()].filter((i) => !i.trashed) // 휴지통에 없는 것
  const files = () => live().filter((i) => !i.marker)
  const allFolders = () => [...new Set(live().map((i) => i.folder))]
  const trash = () => [...items.values()].filter((i) => i.trashed)

  function persist() {
    // 받는 도중에도 저장합니다. 끝날 때까지 미루면, 그전에 새로고침했을 때 예전 목록으로 돌아갑니다.
    if (isDemo || offline || (!loaded && !cached.length) || saveTimer) return
    saveTimer = window.setTimeout(() => {
      saveTimer = 0
      saveSnapshot(drive.account, [...items.values()])
    }, 500)
  }

  /**
   * 목록은 최신 것부터 옵니다. 이번 묶음까지의 범위에 있던 파일 중 안 보이는 것은 지워진 것이라,
   * 끝까지 받기를 기다리지 않고 바로 뺍니다. 뺀 것이 있으면 true
   */
  function dropMissing(batch: DriveItem[], before: Set<number>, seen: { has(id: number): boolean }) {
    if (!batch.length) return false
    const oldest = Math.min(...batch.map((i) => i.id))
    let dropped = false
    for (const id of before) {
      if (id < oldest || seen.has(id)) continue
      before.delete(id)
      selected.delete(id)
      dropped = items.delete(id) || dropped
    }
    return dropped
  }

  type ThumbJob = { el: HTMLElement; item: DriveItem }
  const thumbQueue: ThumbJob[] = []
  const frameQueue: ThumbJob[] = [] // 장면을 직접 뽑아야 하는 영상. 오래 걸려서 따로, 하나씩 합니다.
  let thumbWorkers = 0
  let framing = false
  // 미리보기를 여는 동안에는 쉬어서, 보고 있는 것이 먼저 받아지게 합니다.
  async function idle() {
    while (document.querySelector('dialog.preview')) await new Promise((r) => setTimeout(r, 300))
  }
  function keepThumb(id: number, blob: Blob, save = !isDemo && !offline) {
    if (save) saveThumb(id, blob)
    if (!thumbs.has(id)) thumbs.set(id, URL.createObjectURL(blob))
    showThumb(id)
  }
  // 직접 뽑은 장면은 표시해 둬서, 어두워도 다시 뽑지 않습니다.
  const made = (frame: Blob) => new Blob([frame], { type: 'image/jpeg;made=1' })

  const ORIGINAL_THUMB = 15 * 1024 * 1024 // 썸네일이 없는 사진은 이 크기까지 원본을 받아 만듭니다.
  const tries = new Map<number, number>()
  const onScreen = (el: HTMLElement) => {
    const box = el.getBoundingClientRect()
    return box.bottom > -200 && box.top < window.innerHeight + 200
  }
  /** 텔레그램이 썸네일을 안 준 것은 미리보기나 원본으로 만듭니다. */
  async function thumbFromFile(item: DriveItem): Promise<Blob | null> {
    const light = item.preview && drive.preview ? await drive.preview(item) : null
    if (item.kind === 'video') return light && (await videoFrame(light))
    const source = light ?? (item.size <= ORIGINAL_THUMB ? await drive.head(item, item.size) : null)
    return source && (await shrink(source))
  }

  async function loadThumbs() {
    if (thumbWorkers >= 3) return
    thumbWorkers++
    // 가장 나중에 보인 것부터: 빨리 넘겨도 지금 보는 칸이 먼저 채워집니다.
    for (let job = thumbQueue.pop(); job; job = thumbQueue.pop()) {
      await idle()
      const { id, kind } = job.item
      if (!job.el.isConnected) continue
      if (!onScreen(job.el)) {
        observer.observe(job.el) // 다시 보이면 그때 받습니다.
        continue
      }
      try {
        if (thumbs.has(id)) {
          showThumb(id)
          continue
        }
        // 전에 받은 썸네일이 있으면 다시 받지 않습니다.
        const saved = isDemo ? undefined : await loadThumb(id)
        const video = kind === 'video'
        if (saved?.size && (!video || saved.type.includes('made') || offline || !(await isDark(saved)))) {
          keepThumb(id, saved, false)
          continue
        }
        const given = await drive.thumbnail(job.item)
        const dark = !!given && video && (await isDark(given))
        if (given && !dark) keepThumb(id, given)
        else if (!offline && !given && (!video || job.item.preview)) {
          const own = await thumbFromFile(job.item)
          if (own) keepThumb(id, made(own))
          else if (video) {
            frameQueue.push(job)
            loadFrames()
          }
        } else if (video && !offline) {
          if (given) keepThumb(id, given, false) // 뽑는 동안은 검은 것이라도
          frameQueue.push(job)
          loadFrames()
        }
      } catch {
        // 요청 제한 같은 일시적인 실패일 수 있어 잠시 뒤에 두 번까지 다시 해 봅니다.
        const count = (tries.get(id) ?? 0) + 1
        tries.set(id, count)
        const el = job.el
        if (count < 3) setTimeout(() => el.isConnected && observer.observe(el), count * 10_000)
      }
    }
    thumbWorkers--
  }

  async function loadFrames() {
    if (framing) return
    framing = true
    for (let job = frameQueue.pop(); job; job = frameQueue.pop()) {
      await idle()
      const { id } = job.item
      if (!job.el.isConnected) continue
      try {
        let frame: Blob | null = null
        if (drive.range && canStream()) {
          quiet.add(id)
          frame = await videoFrame(streamUrl(id)).finally(() => quiet.delete(id))
        } else {
          const part = await drive.head(job.item, HEAD_BYTES)
          frame = part && (await videoFrame(part))
        }
        if (!frame) continue
        thumbs.delete(id)
        keepThumb(id, made(frame))
      } catch {
        // 다음에 화면에 보일 때 다시 해 봅니다.
      }
    }
    framing = false
  }
  // 받는 사이 목록이 다시 그려졌을 수 있어 지금 화면의 칸을 찾습니다.
  function showThumb(id: number) {
    const el = list.querySelector(`.thumb[data-id="${id}"]`)
    el?.replaceChildren(h('img', { src: thumbs.get(id)!, alt: '', className: 'fresh' }))
  }
  /** 앞부분만으로 못 만든 영상은 한 번 재생하면 썸네일이 생깁니다. */
  async function keepFrame(item: DriveItem, blob: Blob) {
    if (thumbs.has(item.id)) return
    const frame = await videoFrame(blob)
    if (frame) keepThumb(item.id, made(frame), !isDemo)
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      observer.unobserve(entry.target)
      const item = items.get(Number((entry.target as HTMLElement).dataset.id))
      if (!item) continue
      thumbQueue.push({ el: entry.target as HTMLElement, item })
      loadThumbs()
    }
  })

  // ── 화면 뼈대 ──
  const search = h('input', { type: 'search', placeholder: '이름이나 설명으로 검색', 'aria-label': '검색' })
  const picker = h('input', { type: 'file', multiple: true, hidden: true })
  const shelf = h('section', { className: 'shelf', 'aria-label': '종류별 용량' })
  const crumbs = h('nav', { className: 'crumbs', 'aria-label': '현재 폴더' })
  const actions = h('div', { className: 'actions' })
  scrollFade(crumbs)
  const list = h('ul', { className: 'files' })
  longPressSelect(list, grab)
  serveStreams(async (id, start) => {
    const item = items.get(id)
    if (!item || !drive.range) return null
    return { data: await drive.range(item, start), size: item.size, mime: mimeOf(item.mime, item.name) }
  })
  const more = h('button', { className: 'more', hidden: true, onclick: () => ((limit += PAGE), render()) }, '더 보기')
  const status = h('p', { className: 'status', role: 'status' })
  const drop = h('div', { className: 'drop', hidden: true })
  const content_ = h('div', { className: 'content' }, status, list, more)
  // 파일 목록 위 두 줄: 현재 위치, 그리고 정렬·보기 방식
  const backButton: HTMLButtonElement = h('button', { className: 'gear back', 'aria-label': '뒤로', hidden: true, onclick: goBack }, icon(BACK))
  const folderMenu: HTMLButtonElement = h('button', {
    className: 'gear overflow',
    'aria-label': '폴더 작업',
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    hidden: true,
    onclick: () =>
      popupMenu(folderMenu, '폴더', [['rename', '폴더 이름 바꾸기'], ['delete', '폴더 삭제']], '', (value) =>
        value === 'rename' ? renameFolder(folder) : removeFolder(),
      ),
  }, '⋯')
  const sortButton: HTMLButtonElement = h('button', {
    className: 'gear tool',
    'aria-label': '정렬',
    title: '정렬',
    'aria-haspopup': 'dialog',
    'aria-expanded': 'false',
    onclick: () =>
      popover(
        sortButton,
        h(
          'div',
          { className: 'menu sort-panel', role: 'dialog', 'aria-label': '정렬' },
          segmented('정렬 기준', [['name', '이름순'], ['date', '날짜순'], ['size', '크기순']], settings.sort, (sort) => change({ sort })),
          toggle('거꾸로 (Re)', settings.reverse, (reverse) => change({ reverse })),
          segmented('폴더', [['mixed', '섞기'], ['top', '위'], ['bottom', '아래']], settings.folders, (folders) => change({ folders })),
        ),
      ),
  }, icon(SORT))
  // 누를 때마다 목록과 바둑판이 바로 바뀝니다.
  const viewButton: HTMLButtonElement = h('button', {
    className: 'gear tool',
    onclick: () => change({ view: settings.view === 'grid' ? 'list' : 'grid' }),
  })
  const flatButton = h('button', { className: 'gear tool', onclick: () => (clearSelection(), change({ flat: !settings.flat })) }, icon(FLAT))
  const toolbar = h(
    'div',
    { className: 'toolbar' },
    h('div', { className: 'location' }, backButton, crumbs, folderMenu),
    h('div', { className: 'controls' }, flatButton, sortButton, viewButton),
  )

  // + 버튼: 누르면 직사각형으로 펼쳐져 새 폴더와 파일 올리기를 고릅니다.
  const addToggle: HTMLButtonElement = h('button', {
    className: 'add-toggle',
    'aria-label': '추가',
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    disabled: offline,
    onclick: () => openAdd(true),
  }, '+')
  const addItem = (label: string, run: () => void) =>
    h('button', { role: 'menuitem', onclick: () => (openAdd(false), run()) }, label)
  const addMenu = h(
    'div',
    { className: 'add-menu', role: 'menu', 'aria-label': '추가', inert: true },
    addItem('새 폴더', () => newFolder()),
    addItem('파일 올리기', () => picker.click()),
  )
  const add = h('div', { className: 'add' }, addMenu, addToggle)
  function openAdd(open: boolean) {
    add.classList.toggle('open', open)
    addMenu.inert = !open
    addToggle.setAttribute('aria-expanded', String(open))
  }
  document.addEventListener('pointerdown', (e) => {
    if (!add.contains(e.target as Node)) openAdd(false)
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') openAdd(false)
  })

  function change(patch: Partial<Settings>) {
    Object.assign(settings, patch)
    applySettings(settings)
    entering = true
    render()
  }

  function openSettings() {
    let close = () => {}
    const sync = h('p', { className: 'sync-line', role: 'status' })
    const tick = () => {
      const left = Math.ceil((Math.max(waitUntil, loadFailed ? retryAt : 0) - Date.now()) / 1000)
      sync.textContent = left > 0 ? `동기화 ${left}초 남음` : locked() ? '동기화 중…' : loadFailed ? '동기화 대기 중' : '동기화 완료'
    }
    tick()
    const ticking = window.setInterval(() => (sync.isConnected ? tick() : clearInterval(ticking)), 1000)
    const dialog = h(
      'dialog',
      { className: 'sheet settings', 'aria-label': '설정' },
      h('div', { className: 'sheet-head' }, h('h2', {}, '설정'), h('button', { className: 'link', onclick: () => close() }, '완료')),
      h(
        'button',
        { className: 'refresh', onclick: () => (offline ? location.reload() : (close(), refresh())) },
        offline ? '다시 연결' : '새로고침',
      ),
      offline || isDemo ? '' : sync,
      h('button', { className: 'refresh', onclick: () => (close(), openTrash()) }, `휴지통 (${trash().length}개)`),
      h(
        'section',
        {},
        segmented('바둑판 크기', [['small', '작게'], ['medium', '보통'], ['large', '크게']], settings.tile, (tile) => change({ tile })),
        toggle('파일 크기·날짜 표시', settings.info, (info) => change({ info })),
      ),
      h(
        'section',
        {},
        segmented('화면 테마', [['auto', '자동'], ['light', '밝게'], ['dark', '어둡게']], settings.theme, (theme) => change({ theme })),
        toggle('애니메이션', settings.motion, (motion) => change({ motion })),
        toggle('블러 효과', settings.blur, (blur) => change({ blur })),
      ),
      h(
        'section',
        {},
        h('p', { className: 'account-name' }, drive.account.name),
        h(
          'div',
          { className: 'row' },
          h('button', { className: 'danger', disabled: offline, onclick: () => (close(), logOut()) }, isDemo ? '체험 끝내기' : '로그아웃'),
        ),
      ),
    )
    close = openDialog(dialog)
  }

  const clearSearch = h('button', { className: 'search-clear', type: 'button', 'aria-label': '검색어 지우기' }, '✕')
  clearSearch.onclick = () => showSearch(false)
  const searchButton = h('button', {
    className: 'gear',
    'aria-label': '검색 열기',
    'aria-expanded': 'false',
    title: '검색',
    onclick: () => showSearch(!searchBar.classList.contains('open')),
  }, icon(SEARCH))
  const searchField = h('div', { className: 'search-field', inert: true }, search, clearSearch)
  const searchBar = h('div', { className: 'search' }, searchButton, searchField)
  function showSearch(open: boolean) {
    searchBar.classList.toggle('open', open)
    searchField.inert = !open // 닫힌 동안에는 초점이 가지 않게
    searchButton.setAttribute('aria-expanded', String(open))
    // 아이폰은 누른 자리에서 바로 초점을 줘야 키보드가 올라옵니다.
    if (open) return search.focus()
    search.blur()
    if (!search.value) return
    search.value = ''
    search.oninput!(new Event('input'))
  }
  search.oninput = () => {
    query = search.value.trim().toLowerCase()
    limit = PAGE
    entering = true
    clearSelection() // 안 보이는 파일이 선택된 채 지워지지 않게 합니다.
    render()
  }
  picker.onchange = () => {
    upload([...(picker.files ?? [])])
    picker.value = ''
  }

  root.replaceChildren(
    h(
      'div',
      { className: 'drive' },
      h(
        'header',
        {},
        h('strong', { className: 'brand' }, '저장함'),
        h('span', { className: 'search-slot' }), // 검색창이 겹쳐 놓일 자리
        h('button', { className: 'gear', 'aria-label': '설정', title: '설정', onclick: openSettings }, icon(GEAR)),
        searchBar,
      ),
      isDemo
        ? h('p', { className: 'notice' }, '체험 모드입니다. 여기서 바꾼 내용은 텔레그램에 저장되지 않습니다.')
        : null,
      offline
        ? h(
            'p',
            { className: 'notice' },
            `오프라인입니다. ${new Date(offlineSince).toLocaleString('ko-KR')}에 저장한 목록이며, 전에 열어 본 사진만 볼 수 있습니다.`,
          )
        : null,
      h(
        'main',
        {},
        shelf,
        toolbar,
        content_,
        actions,
      ),
      add,
      picker,
      drop,
    ),
  )

  // ── 그리기 ──
  function visible(): DriveItem[] {
    // 종류만 고르면 폴더 구조를 그대로 두고, 검색할 때만 하위 폴더까지 펼쳐 찾습니다.
    const out = files().filter((i) => {
      if (query || settings.flat ? !inFolder(i.folder, folder) : i.folder !== folder) return false
      if (kind && i.kind !== kind) return false
      return !query || `${i.name}\n${i.note}`.toLowerCase().includes(query)
    })
    return out.sort(compare)
  }

  interface Sortable {
    name: string
    size: number
    date: number
  }
  function compare(a: Sortable, b: Sortable): number {
    const order =
      settings.sort === 'name' ? a.name.localeCompare(b.name, 'ko', { numeric: true })
      : settings.sort === 'size' ? b.size - a.size
      : b.date - a.date
    return settings.reverse ? -order : order
  }

  function renderShelf() {
    const totals = new Map<Kind, { count: number; size: number }>()
    let size = 0
    for (const i of files()) {
      const t = totals.get(i.kind) ?? { count: 0, size: 0 }
      totals.set(i.kind, { count: t.count + 1, size: t.size + i.size })
      size += i.size
    }
    const bar = h('div', { className: 'bar', 'aria-hidden': 'true' })
    const legend = h('div', { className: 'legend' })
    for (const k of Object.keys(KINDS) as Kind[]) {
      const t = totals.get(k)
      if (!t) continue
      const choose = () => {
        kind = kind === k ? null : k
        limit = PAGE
        entering = true
        clearSelection()
        render()
      }
      const part = h('span', { 'data-kind': k, className: kind && kind !== k ? 'dim' : '', onclick: choose })
      part.style.flexGrow = String(t.size / (size || 1))
      bar.append(part)
      legend.append(
        h(
          'button',
          {
            'data-kind': k,
            'aria-pressed': kind === k,
            onclick: choose,
          },
          h('i', {}),
          `${KINDS[k].label} ${t.count}개`,
          h('small', {}, formatSize(t.size)),
        ),
      )
    }
    shelf.replaceChildren(
      h(
        'div',
        { className: 'shelf-top' },
        h('p', { className: 'total' }, h('b', {}, formatSize(size)), h('span', {}, `파일 ${files().length}개 보관 중`)),
        transfers.badge,
      ),
      bar,
      legend,
    )
  }

  function openFolder(path: string, record = true) {
    if (record) back.push(path)
    // 밖으로 나갈 때는 왼쪽에서, 안으로 들어갈 때는 오른쪽에서 들어옵니다.
    const from = path === folder ? 0 : inFolder(folder, path) ? -1 : 1
    folder = path
    // 검색 결과에서 폴더를 열면 검색을 끝내고 그 안을 보여줍니다.
    query = search.value = ''
    showSearch(false)
    clearSelection()
    limit = PAGE
    render()
    window.scrollTo(0, 0)
    slide(from)
  }

  const parentOf = (path: string) => path.split('/').slice(0, -1).join('/')
  function goBack() {
    if (back.canGoBack()) history.back()
    else openFolder(parentOf(folder))
  }
  const back = watchBack(folder, (path) => {
    // 그사이 없어진 폴더는 남아 있는 상위 폴더로
    while (path && !allFolders().some((f) => inFolder(f, path))) path = parentOf(path)
    if (path !== folder) openFolder(path, false)
  })

  function slide(from: number) {
    if (!from || !settings.motion || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    content_.animate(
      [
        { opacity: 0, translate: `${from * 56}px 0` },
        { opacity: 1, translate: '0 0' },
      ],
      { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    )
  }

  function renderCrumbs() {
    const parts = folder ? folder.split('/') : []
    const go = (path: string) => () => openFolder(path)
    crumbs.hidden = !folder // 처음 화면에는 위치를 적지 않습니다.
    crumbs.replaceChildren(h('button', { className: 'link', 'data-path': '', onclick: go('') }, '전체'))
    parts.forEach((part, i) =>
      crumbs.append('/', h('button', { className: 'link', 'data-path': parts.slice(0, i + 1).join('/'), onclick: go(parts.slice(0, i + 1).join('/')) }, part)),
    )
    crumbs.scrollLeft = crumbs.scrollWidth // 깊은 폴더는 끝(지금 위치)이 보이게
    fadeEdges(crumbs)
    backButton.hidden = !folder
    backButton.dataset.path = parentOf(folder)
    folderMenu.hidden = !folder || offline
    folderMenu.disabled = locked()
    viewButton.replaceChildren(icon(settings.view === 'grid' ? GRID : LIST))
    flatButton.title = settings.flat ? '폴더로 나눠 보기' : '폴더 풀어 보기'
    flatButton.setAttribute('aria-label', flatButton.title)
    flatButton.classList.toggle('on', settings.flat)
    viewButton.title = settings.view === 'grid' ? '목록으로 보기' : '바둑판으로 보기'
    viewButton.setAttribute('aria-label', viewButton.title)
  }

  function row(item: DriveItem): HTMLElement {
    const thumb = h('span', { className: 'thumb', 'data-id': item.id, 'data-kind': item.kind }, KINDS[item.kind].badge)
    const cached = thumbs.get(item.id)
    if (cached) thumb.replaceChildren(h('img', { src: cached, alt: '' }))
    else if (item.kind === 'image' || item.kind === 'video') observer.observe(thumb)

    const check = h('input', {
      type: 'checkbox',
      checked: selected.has(item.id),
      'aria-label': `${item.name} 선택`,
      onchange: () => {
        if (check.checked) selected.add(item.id)
        else selected.delete(item.id)
        li.classList.toggle('selected', check.checked)
        renderActions()
      },
    })
    const where = query && item.folder ? `${item.folder}, ` : ''
    check.disabled = offline
    const li = h(
      'li',
      { className: selected.has(item.id) ? 'selected' : '' },
      check,
      h(
        'button',
        { className: 'open', onclick: () => preview(item) },
        thumb,
        scrollFade(h('span', { className: 'name', title: item.name }, item.name)),
        h(
          'small',
          {},
          `${where}${formatSize(item.size)}, ${new Date(item.date).toLocaleDateString('ko-KR')}`,
        ),
      ),
    )
    return li
  }

  /** 폴더의 정렬 기준: 안의 파일 크기 합과 가장 최근 날짜 */
  function folderInfo(path: string) {
    const inside = live().filter((i) => inFolder(i.folder, path))
    const real = inside.filter((i) => !i.marker && (!kind || i.kind === kind))
    return {
      path,
      name: path.slice(path.lastIndexOf('/') + 1),
      count: real.length,
      size: real.reduce((s, i) => s + i.size, 0),
      date: inside.reduce((d, i) => Math.max(d, i.date), 0),
    }
  }

  function folderRow({ path, name, count, size }: ReturnType<typeof folderInfo>): HTMLElement {
    // 검색 결과의 폴더는 어디에 있는지도 알려 줍니다.
    const parent = path.slice(0, -name.length - 1)
    const where = query && parent !== folder ? `${parent}, ` : ''
    const check = h('input', {
      type: 'checkbox',
      checked: selectedFolders.has(path),
      disabled: offline,
      'aria-label': `${name} 폴더 선택`,
      onchange: () => {
        if (check.checked) selectedFolders.add(path)
        else selectedFolders.delete(path)
        li.classList.toggle('selected', check.checked)
        renderActions()
      },
    })
    const li = h(
      'li',
      { className: selectedFolders.has(path) ? 'folder selected' : 'folder', 'data-path': path },
      check,
      h(
        'button',
        { className: 'open', onclick: () => openFolder(path) },
        h('span', { className: 'thumb' }, folderIcon() as unknown as Node),
        scrollFade(h('span', { className: 'name', title: name }, name)),
        h('small', {}, where + (count ? `${count}개, ${formatSize(size)}` : '비어 있음')),
      ),
    )
    return li
  }

  const chosenItems = () => [...selected].map((id) => items.get(id)).filter((i): i is DriveItem => !!i)

  function renderActions() {
    const count = chosenItems().length + selectedFolders.size
    actions.hidden = !count
    list.classList.toggle('selecting', !!count) // 체크박스는 고르는 동안에만 보입니다.
    if (!count) return actions.replaceChildren()
    // 고른 것은 누르는 순간에 다시 읽습니다. 고른 폴더 안의 폴더는 함께 처리되므로 뺍니다.
    const chosen = () => ({
      files: chosenItems(),
      folders: [...selectedFolders].filter((f) => ![...selectedFolders].some((p) => p !== f && inFolder(f, p))),
    })
    const button = (path: string, short: string, label: string, run: () => void, props: { disabled?: boolean; className?: string } = {}) =>
      h('button', { ...props, 'aria-label': label, title: label, onclick: run }, icon(path), h('span', {}, short))
    actions.replaceChildren(
      button(CLOSE, `${count}개`, '선택 해제', () => (clearSelection(), render())),
      button(DOWNLOAD, '받기', '다운로드', () => {
        const { files, folders } = chosen()
        download(withContents(files, folders).filter((i) => !kind || i.kind === kind))
      }, { disabled: offline }),
      button(MOVE, '이동', '폴더로 이동', () => {
        const { files, folders } = chosen()
        move(files, folders)
      }, { disabled: locked() }),
      button(RENAME, '이름', '이름 바꾸기', () => {
        const { files, folders } = chosen()
        folders.length ? renameFolder(folders[0]) : rename(files[0])
      }, { disabled: locked() || count !== 1 }),
      button(ALL, '전체', '모두 선택', () => {
        visible().forEach((i) => selected.add(i.id))
        shownFolders().forEach((f) => selectedFolders.add(f))
        render()
      }),
      button(TRASH, '삭제', '삭제', () => {
        const { files, folders } = chosen()
        remove(files, folders)
      }, { disabled: locked(), className: 'danger' }),
    )
  }

  /** 지금 화면에 보이는 폴더. 검색 중에는 이름이 맞는 하위 폴더를 모두 찾습니다. */
  function shownFolders(): string[] {
    // 종류를 고르면 그 파일이 든 폴더만 보여줍니다.
    const has = (path: string) => !kind || files().some((i) => i.kind === kind && inFolder(i.folder, path))
    if (!query && settings.flat) return []
    if (!query) return childFolders(allFolders(), folder).map((n) => (folder ? `${folder}/${n}` : n)).filter(has)
    const all = new Set<string>()
    for (const f of allFolders()) {
      const parts = f ? f.split('/') : []
      parts.forEach((_, i) => all.add(parts.slice(0, i + 1).join('/')))
    }
    return [...all].filter(
      (f) => f !== folder && inFolder(f, folder) && f.slice(f.lastIndexOf('/') + 1).toLowerCase().includes(query) && has(f),
    )
  }


  /** 고른 파일과, 고른 폴더 안의 모든 파일 */
  const withContents = (chosen: DriveItem[], folders: string[]) => [
    ...new Set([...chosen, ...files().filter((i) => folders.some((f) => inFolder(i.folder, f)))]),
  ]

  function render() {
    onFolder(folder)
    observer.disconnect()
    // 보고 있던 종류의 파일이 모두 없어지면 필터를 풉니다.
    if (kind && !busy && !files().some((i) => i.kind === kind)) kind = null
    onFolder(folder)
    renderShelf()
    renderCrumbs()
    list.classList.toggle('grid', settings.view === 'grid')
    const paths = shownFolders()
    // 없어진 폴더는 선택에서 뺍니다.
    for (const path of selectedFolders) if (!paths.includes(path)) selectedFolders.delete(path)
    renderActions()
    const shown = visible()
    const folders = paths.map(folderInfo).sort(compare)
    let rows: HTMLElement[]
    let total = shown.length
    if (settings.folders === 'mixed') {
      const mixed = [...folders, ...shown].sort(compare)
      total = mixed.length
      rows = mixed.slice(0, limit).map((x) => ('path' in x ? folderRow(x) : row(x)))
    } else {
      const top = settings.folders === 'top'
      const fileRows = shown.slice(0, limit).map(row)
      rows = top ? [...folders.map(folderRow), ...fileRows] : [...fileRows, ...folders.map(folderRow)]
    }
    list.replaceChildren(...rows)
    more.hidden = total <= limit
    list.classList.toggle('enter', entering && !!list.childElementCount)
    if (list.childElementCount) {
      ;[...list.children].slice(0, 16).forEach((li, i) => (li as HTMLElement).style.setProperty('--i', String(i)))
      entering = false
    }
    if (!busy && !loadFailed) {
      status.textContent =
        folders.length || shown.length ? ''
        : query || kind ? '조건에 맞는 파일이 없습니다.'
        : '비어 있습니다. 파일을 끌어다 놓거나 업로드를 누르세요.'
    }
    persist()
  }

  // ── 동작 ──
  /** 다른 기기에서 새로 저장한 것만 가볍게 받아 옵니다. */
  async function syncNew() {
    if (loadFailed) return retry()
    if (isDemo || offline || busy || !loaded || document.visibilityState !== 'visible') return
    if (!navigator.onLine || Date.now() - syncedAt < 20_000) return
    syncedAt = Date.now()
    try {
      const fresh: DriveItem[] = []
      await drive.list((batch) => fresh.push(...batch), loading.signal, Math.max(0, ...items.keys()))
      const added = fresh.filter((i) => !items.has(i.id))
      if (!added.length || busy) return
      for (const item of added) items.set(item.id, item)
      render()
    } catch {
      // 다음에 다시 시도합니다. 직접 새로고침하면 오류를 보여줍니다.
    }
  }

  /** 다른 기기에서 옮기거나 지운 것까지 조용히 맞춥니다. */
  async function syncAll() {
    if (loadFailed) return retry()
    if (isDemo || offline || busy || !loaded || document.visibilityState !== 'visible') return
    // 전체 목록을 자주 받으면 텔레그램이 요청을 제한하므로, 평소에는 새 파일만 확인합니다.
    if (!navigator.onLine || Date.now() - fullSyncedAt < FULL_SYNC_EVERY) return syncNew()
    fullSyncedAt = syncedAt = Date.now()
    const { signal } = loading
    const before = new Set(items.keys())
    const fresh = new Map<number, DriveItem>()
    try {
      // 파일이 많으면 중간에 제한이 걸립니다. 처음부터 다시 받지 않게 조용히 기다렸다 이어 받습니다.
      await drive.list((batch) => {
        if (signal.aborted || busy) return
        let changed = false
        for (const item of batch) {
          fresh.set(item.id, item)
          if (JSON.stringify(items.get(item.id)) === JSON.stringify(item)) continue
          items.set(item.id, item)
          changed = true
        }
        if (dropMissing(batch, before, fresh) || changed) render()
      }, signal, 0, (seconds) => (waitUntil = Date.now() + seconds * 1000))
    } catch {
      return
    }
    if (signal.aborted || busy) return
    if (!isDemo) localStorage.setItem(FULL_SYNCED, String(Date.now()))
    let changed = false
    for (const id of before) {
      if (fresh.has(id)) continue
      items.delete(id)
      selected.delete(id)
      changed = true
    }
    if (changed) render()
  }

  /** 앱을 보고 있고 다시 해도 될 때만 다시 받습니다. 아니면 다음 확인 때 합니다. */
  function retry() {
    if (loadFailed && !busy && navigator.onLine && document.visibilityState === 'visible' && Date.now() >= retryAt) refresh()
  }

  async function refresh() {
    if (changing) return
    clearTimeout(retryTimer)
    loadFailed = false
    loading.abort()
    const current = (loading = new AbortController())
    const seen = new Set<number>()
    const before = new Set(items.keys()) // 불러오는 사이 올린 파일은 지우지 않습니다.
    const loadingText = cached.length ? '최신 목록을 확인하는 중…' : '저장된 메시지를 불러오는 중…'
    status.textContent = loadingText
    busy = true
    try {
      await drive.list((batch) => {
        if (current.signal.aborted) return
        for (const item of batch) {
          items.set(item.id, item)
          seen.add(item.id)
        }
        dropMissing(batch, before, seen)
        status.textContent = cached.length ? loadingText : `저장된 메시지를 불러오는 중… ${seen.size}개`
        render()
      }, current.signal, 0, (seconds) => {
        waitUntil = Date.now() + seconds * 1000 // 남은 시간은 설정에서 보여줍니다.
        status.textContent = cached.length ? '' : `저장된 메시지를 불러오는 중… ${seen.size}개`
      })
      if (current.signal.aborted) return
      for (const id of before) if (!seen.has(id)) items.delete(id)
      syncedAt = fullSyncedAt = Date.now()
      if (!isDemo && !offline) localStorage.setItem(FULL_SYNCED, String(fullSyncedAt))
      busy = false
      loaded = true
      // 기억해 둔 폴더가 그사이 없어졌으면 처음으로 갑니다.
      if (folder && !allFolders().some((f) => inFolder(f, folder))) openFolder('')
      render()
      migrateDrafts()
    } catch (e) {
      if (current.signal.aborted) return
      busy = false
      loadFailed = true
      render()
      // 요청 제한이면 남은 시간이 줄어듭니다. 시간이 되면 알아서 다시 불러옵니다.
      showError(status, e, (t) => `불러오지 못했습니다. ${t}`)
      retryAt = Date.now() + retryDelay(e)
      retryTimer = window.setTimeout(retry, retryAt - Date.now())
    }
  }

  function upload(files: File[]) {
    if (offline) return toast(OFFLINE_MESSAGE)
    const target = folder
    const max = (drive.account.premium ? 4 : 2) * 1024 ** 3
    for (const file of files) {
      if (!file.size || file.size > max) {
        toast(`${file.name}: ${file.size ? `${formatSize(max)}를 넘어` : '빈 파일이라'} 올릴 수 없습니다.`)
        continue
      }
      transfers.add(
        `올리기 ${file.name}`,
        async (opts) => {
          const item = await drive.upload(file, target, opts)
          items.set(item.id, item)
          render()
          queuePreview(item, file)
        })
    }
  }

  async function download(chosen: DriveItem[]) {
    if (!chosen.length) return toast('받을 파일이 없습니다.')
    if (savesByShare()) {
      const total = chosen.reduce((sum, i) => sum + i.size, 0)
      return transfers.add(
        chosen.length === 1 ? `받기 ${chosen[0].name}` : `받기 ${chosen.length}개`,
        async ({ signal, onProgress }) => {
          const files: File[] = []
          let before = 0
          for (const item of chosen) {
            const blob = await content(item, { signal, onProgress: (done) => onProgress(before + done, total) })
            signal.throwIfAborted()
            if (blob) files.push(shareable(item, blob))
            before += item.size
          }
          return { label: '저장', run: () => share(files) }
        })
    }
    try {
      const target = await chooseTarget(chosen)
      if (!target) return
      for (const item of chosen) transfers.add(`받기 ${item.name}`, (opts) => target(item, drive, opts))
    } catch (e) {
      toast(explain(e))
    }
  }

  /** 여러 항목을 순서대로 바꿉니다. 실패하면 멈추고 어디까지 됐는지 알려 줍니다. */
  let gone = 0 // 방금 바꾸는 중에, 텔레그램에 이미 없어서 목록에서 뺀 개수
  const goneNote = () => (gone ? ` ${gone}개는 텔레그램에 이미 없어 목록에서 뺐습니다.` : '')

  const locked = () => busy && !changing // 목록을 받는 중. 옮기는 중에는 다음 작업을 받아 둡니다.

  async function apply(
    targets: DriveItem[],
    change: (i: DriveItem) => { folder?: string; name?: string; trashed?: boolean },
    progress?: string, // 작업 상자에 보일 이름
  ): Promise<boolean> {
    if (busy) {
      toast('목록을 불러오는 중입니다. 끝난 뒤 다시 해 주세요.')
      return false
    }
    // 이미 원하는 상태인 항목은 건드리지 않습니다(전달 메시지의 불필요한 복사 방지).
    targets = targets.filter((i) => Object.entries(change(i)).some(([key, value]) => i[key as 'folder' | 'name' | 'trashed'] !== value))
    const forwarded = targets.filter((i) => i.forwarded).length
    if (forwarded) {
      const ok = await ask({
        title: '전달받은 메시지가 있습니다',
        message: `${forwarded}개는 직접 수정할 수 없어, 새 메시지로 복사한 뒤 원본을 삭제합니다. ‘전달됨’ 표시와 원래 날짜는 사라집니다.`,
        ok: '계속',
      })
      if (ok === null) return false
    }
    loading.abort()
    loading = new AbortController()
    busy = changing = true
    let done = 0
    let skipped = 0 // 거절당한 것
    let failure = ''
    let cause: unknown
    gone = 0
    const job = targets.length ? transfers.task(progress ?? '변경', targets.length) : null
    let shown = Date.now()
    for (const item of targets) {
      if (job?.signal.aborted) break
      // 옮긴 것이 바로 사라지게 가끔 다시 그립니다.
      if (Date.now() - shown > 1000) (render(), (shown = Date.now()))
      try {
        const next = await drive.update(item, change(item))
        items.delete(item.id)
        items.set(next.id, next)
        selected.delete(item.id)
        done++
        job?.update(done)
      } catch (e) {
        // 한 파일의 문제면 빼고 계속합니다. 요청 제한이나 끊김처럼 다 막히는 것만 멈춥니다.
        if (e instanceof GoneError) {
          items.delete(item.id)
          selected.delete(item.id)
          gone++
        } else if (e instanceof RejectedError) {
          skipped++
          cause = e
        } else {
          cause = e
          failure = 'stopped'
          break
        }
        job?.update(done + gone + skipped)
      }
    }
    if (failure || skipped) failure = `${targets.length}개 중 ${done}개만 바꿨습니다.${goneNote()}`
    if (job?.signal.aborted) failure = `취소했습니다. ${targets.length}개 중 ${done}개만 바꿨습니다.`
    if (failure && cause) job?.fail(cause)
    else job?.done(failure || undefined)
    busy = changing = false
    render()
    // 요청 제한이면 알림에서도 남은 시간이 줄어듭니다.
    if (failure && cause) showError(toast(failure, 15_000), cause, (t) => `${failure} ${t}`)
    else if (failure) toast(failure)
    return !failure
  }

  async function newFolder() {
    const name = await ask({ title: '새 폴더', input: 'text', ok: '만들기' })
    const relative = cleanFolder(name ?? '')
    if (!relative) return
    const path = folder ? `${folder}/${relative}` : relative
    if (allFolders().some((f) => inFolder(f, path))) return toast('이미 있는 폴더입니다.')
    try {
      const marker = await drive.createFolder(path)
      items.set(marker.id, marker)
      render()
    } catch (e) {
      toast(`폴더를 만들지 못했습니다. ${explain(e)}`)
    }
  }

  async function migrateDrafts() {
    if (isDemo || offline) return
    let drafts: unknown
    try {
      drafts = JSON.parse(localStorage.getItem(DRAFTS) ?? '[]')
    } catch {
      drafts = []
    }
    if (!Array.isArray(drafts) || !drafts.length) return
    try {
      for (const draft of drafts) {
        const path = cleanFolder(String(draft))
        if (!path || allFolders().some((f) => inFolder(f, path))) continue
        const marker = await drive.createFolder(path)
        items.set(marker.id, marker)
      }
      localStorage.removeItem(DRAFTS)
      render()
    } catch {
      // 다음에 열 때 다시 옮깁니다.
    }
  }

  async function move(chosen: DriveItem[], folders: string[]) {
    const movable = chosen.filter((i) => i.editable)
    if (!movable.length && !folders.length) return toast('스티커와 원형 영상은 옮길 수 없습니다.')
    const inSelected = (path: string) => folders.some((f) => inFolder(path, f))
    const to = await pickFolder(allFolders(), folder, inSelected)
    if (to !== null) await moveTo(chosen, folders, to)
  }

  /** 고른 것을 꾹 눌러 끌면 따라옵니다. 폴더 위에 머물면 들어가고, 놓는 곳으로 옮깁니다. */
  function grab(start: DragStart) {
    if (locked()) return toast('목록을 불러오는 중입니다. 끝난 뒤 다시 해 주세요.')
    const chosen = chosenItems()
    const folders = [...selectedFolders].filter((f) => ![...selectedFolders].some((p) => p !== f && inFolder(f, p)))
    const origin = folder
    const count = chosen.length + folders.length
    drag(start, {
      label: `${count}개 옮기기`,
      allowed: (path) => !folders.some((f) => inFolder(path, f)),
      open: (path) => path !== folder && openFolder(path),
      drop: (path) => {
        const to = path ?? folder
        // 그 자리에 도로 놓았으면 아무것도 하지 않습니다.
        if (path === null && to === origin) return
        if (folders.some((f) => inFolder(to, f))) return toast('폴더를 자기 안으로는 옮길 수 없습니다.')
        moveTo(chosen, folders, to)
      },
    })
  }

  async function moveTo(chosen: DriveItem[], folders: string[], to: string) {
    const movable = chosen.filter((i) => i.editable)
    if (!movable.length && !folders.length) return toast('스티커와 원형 영상은 옮길 수 없습니다.')
    if (!folders.length && movable.every((i) => i.folder === to)) return toast('이미 그 폴더에 있습니다.')
    clearSelection()
    render()
    await serial(() => runMove(current(movable), folders, to, chosen.length - movable.length))
  }

  async function runMove(movable: DriveItem[], folders: string[], to: string, skipped: number) {
    const moves = folders
      .map((from): [string, string] => [from, cleanFolder(`${to}/${from.split('/').pop()}`)])
      .filter(([from, dest]) => from !== dest)
    if (!(await relocate(moves, movable, to, [], '이동'))) return
    toast(`${movable.length + folders.length - gone}개를 ‘${to || '최상위'}’ 폴더로 옮겼습니다.${goneNote()}${skipped ? ` 스티커·원형 영상 ${skipped}개는 옮길 수 없습니다.` : ''}`)
  }

  async function rename(item: DriveItem) {
    if (!item.editable) return toast('스티커와 원형 영상은 이름을 바꿀 수 없습니다.')
    const value = await ask({ title: '이름 바꾸기', input: 'text', value: item.name, ok: '바꾸기' })
    if (!value?.trim()) return
    const name = item.kind === 'note' ? value.trim() : keepExtension(value.trim(), item.name)
    if (name === item.name) return
    await serial(() => apply(current([item]), () => ({ name })))
  }

  /** 폴더 경로를 바꾸면서 그 안의 파일과 빈 폴더를 함께 옮깁니다. files는 to 폴더로 옮깁니다. */
  async function relocate(moves: [string, string][], files: DriveItem[] = [], to = '', skip: DriveItem[] = [], progress?: string): Promise<boolean> {
    const swap = (p: string) => {
      const found = moves.find(([from]) => inFolder(p, from))
      return found ? cleanFolder(found[1] + p.slice(found[0].length)) : p
    }
    const parent = (p: string) => p.split('/').slice(0, -1).join('/')
    // 없애는 폴더(상위로 합치는 것)의 표시 메시지는 옮기지 않고 지웁니다.
    const doomed = live().filter(
      (i) => i.marker && moves.some(([from, dest]) => i.folder === from && dest === parent(from)),
    )
    const apart = new Set([...doomed, ...files, ...skip].map((i) => i.id)) // 따로 처리하는 것
    const inside = live().filter((i) => !apart.has(i.id) && moves.some(([from]) => inFolder(i.folder, from)))
    const stuck = inside.filter((i) => !i.editable)
    if (stuck.length) {
      toast(`스티커·원형 영상 ${stuck.length}개는 옮길 수 없어 폴더를 바꾸지 않았습니다.`)
      return false
    }
    const moving = new Set(files.map((i) => i.id))
    if (!(await apply([...inside, ...files], (i) => ({ folder: moving.has(i.id) ? to : swap(i.folder) }), progress))) return false
    if (doomed.length) {
      try {
        await drive.remove(doomed)
        for (const i of doomed) items.delete(i.id)
      } catch (e) {
        toast(`폴더를 지우지 못했습니다. ${explain(e)}`)
        return false
      }
    }
    render()
    return true
  }

  async function renameFolder(from: string) {
    const current = from.split('/').pop()!
    const value = await ask({ title: '폴더 이름 바꾸기', input: 'text', value: current, ok: '바꾸기' })
    const name = cleanFolder(value ?? '').replaceAll('/', ' ')
    if (!name || name === current) return
    const to = [...from.split('/').slice(0, -1), name].join('/')
    const open = folder === from
    if (!(await serial(() => relocate([[from, to]])))) return
    if (open) folder = to
    render()
  }

  async function removeFolder() {
    const from = folder
    const count = files().filter((i) => inFolder(i.folder, from)).length
    const ok = await ask({
      title: '폴더 삭제',
      message: count ? `안에 있는 파일 ${count}개는 지우지 않고 상위 폴더로 옮깁니다.` : '빈 폴더를 삭제합니다.',
      ok: '폴더 삭제',
    })
    if (ok === null) return
    const parent = from.split('/').slice(0, -1).join('/')
    if (await serial(() => relocate([[from, parent]]))) openFolder(parent)
  }

  /** 삭제는 휴지통으로 옮깁니다. 설명을 달 수 없는 스티커·원형 영상만 바로 지웁니다. */
  async function remove(chosen: DriveItem[], folders: string[] = []) {
    const keep = chosen.filter((i) => i.editable)
    const fixed = chosen.filter((i) => !i.editable)
    const inside = withContents([], folders).filter((i) => !chosen.some((c) => c.id === i.id)).length
    if (folders.length || fixed.length) {
      const message = [
        keep.length ? `파일 ${keep.length}개는 휴지통으로 옮깁니다.` : '',
        fixed.length ? `스티커·원형 영상 ${fixed.length}개는 휴지통에 넣을 수 없어 영구 삭제합니다.` : '',
        folders.length
          ? `폴더 ${folders.length}개를 없앱니다.${inside ? ` 안에 있는 파일 ${inside}개는 지우지 않고 지금 폴더로 옮깁니다.` : ''}`
          : '',
      ]
      const ok = await ask({
        title: `${chosen.length + folders.length}개를 삭제할까요?`,
        message: message.filter(Boolean).join(' '),
        ok: '삭제',
        danger: true,
      })
      if (ok === null) return
    }
    clearSelection()
    render()
    await serial(() => runRemove(current(keep), current(fixed), current(chosen), folders))
  }

  async function runRemove(keep: DriveItem[], fixed: DriveItem[], chosen: DriveItem[], folders: string[]) {
    // 폴더를 먼저 정리합니다. 중간에 취소하면 아무 파일도 지워지지 않습니다.
    const here = folder
    if (folders.length && !(await relocate(folders.map((f): [string, string] => [f, here]), [], '', chosen))) return
    if (!chosen.length) return toast(`폴더 ${folders.length}개를 삭제했습니다.`)
    if (keep.length && !(await apply(keep, () => ({ trashed: true }), '휴지통으로 이동'))) return
    if (fixed.length && !(await destroy(fixed))) return
    render()
    toast(`${keep.length ? `${keep.length - gone}개를 휴지통으로 옮겼습니다.${goneNote()}` : `${fixed.length}개를 삭제했습니다.`}`)
  }

  /** 텔레그램에서 완전히 지웁니다. */
  async function destroy(targets: DriveItem[]): Promise<boolean> {
    if (busy) {
      toast('목록을 불러오는 중입니다. 끝난 뒤 다시 해 주세요.')
      return false
    }
    loading.abort() // 지우는 중에 뒤에서 받던 목록이 되살리지 않게 합니다.
    loading = new AbortController()
    const job = transfers.task('영구 삭제', targets.length)
    try {
      await drive.remove(targets)
      job.done()
      for (const item of targets) {
        items.delete(item.id)
        selected.delete(item.id)
        removePhoto(item.id)
        removeThumb(item.id)
      }
      render()
      return true
    } catch (e) {
      job.fail(e)
      toast(`삭제하지 못했습니다. ${explain(e)} 새로고침해 확인해 주세요.`)
      return false
    }
  }

  function openTrash() {
    let close = () => {}
    const body = h('div', {})
    const restore = async (targets: DriveItem[]) => {
      await serial(() => apply(current(targets), () => ({ trashed: false }), '복원'))
      draw()
    }
    const purge = async (targets: DriveItem[]) => {
      const ok = await ask({
        title: `${targets.length}개를 영구 삭제할까요?`,
        message: '텔레그램 저장된 메시지에서도 지워지며 되돌릴 수 없습니다.',
        ok: '영구 삭제',
        danger: true,
      })
      if (ok === null) return
      await serial(() => destroy(current(targets)))
      draw()
    }
    function draw() {
      const all = trash().sort((a, b) => b.date - a.date)
      const size = all.reduce((sum, i) => sum + i.size, 0)
      const button = (label: string, run: () => void, className = '') =>
        h('button', { className, disabled: offline, onclick: run }, label)
      body.replaceChildren(
        all.length
          ? h('div', { className: 'row' }, button('모두 복원', () => restore(all)), button('휴지통 비우기', () => purge(all), 'danger'))
          : h('p', {}, '휴지통이 비어 있습니다.'),
        all.length ? h('p', { className: 'status' }, `${all.length}개, ${formatSize(size)}`) : '',
        h(
          'ul',
          { className: 'trash-list' },
          ...all.slice(0, PAGE).map((item) =>
            h(
              'li',
              {},
              h('span', { className: 'name' }, item.name),
              h('small', {}, `${formatSize(item.size)}${item.folder ? `, ${item.folder}` : ''}`),
              button('복원', () => restore([item])),
              button('삭제', () => purge([item]), 'danger'),
            ),
          ),
        ),
      )
      body.querySelectorAll<HTMLElement>('.trash-list .name').forEach(scrollFade)
    }
    const dialog = h(
      'dialog',
      { className: 'sheet trash', 'aria-label': '휴지통' },
      h('div', { className: 'sheet-head' }, h('h2', {}, '휴지통'), h('button', { className: 'link', onclick: () => close() }, '완료')),
      body,
    )
    draw()
    close = openDialog(dialog)
  }

  /** 전에 열어 본 사진은 저장본을 쓰고, 처음이면 받아서 남깁니다. */
  async function content(item: DriveItem, opts: Parameters<typeof toBlob>[2]): Promise<Blob | null> {
    const keep = item.kind === 'image' && !isDemo
    const saved = keep ? await loadPhoto(item.id) : undefined
    if (saved) return (lighten(item, saved), saved)
    if (offline) return null
    const blob = await toBlob(item, drive, opts)
    if (keep) await savePhoto(item.id, blob)
    lighten(item, blob)
    return blob
  }

  // 올린 것의 미리보기는 원본들이 다 올라간 뒤에 (작업 목록 맨 뒤에 섭니다).
  function queuePreview(item: DriveItem, file: File) {
    const over = item.kind === 'image' ? PREVIEW_PHOTO_OVER : item.kind === 'video' ? PREVIEW_VIDEO_OVER : Infinity
    if (!drive.attachPreview || item.size <= over) return
    lightened.add(item.id)
    transfers.add(`미리보기 ${file.name}`, async (opts) => {
      const current = items.get(item.id)
      if (!current || current.preview) return
      const next = await drive.attachPreview!(current, file, opts)
      if (!next || !items.has(next.id)) return
      items.set(next.id, next)
      persist()
    })
  }

  // 예전에 올린 파일은 원본을 받은 김에 가벼운 미리보기를 만들어 붙입니다. 하나씩, 뒤에서.
  let lightening: Promise<unknown> = Promise.resolve()
  const lightened = new Set<number>()
  function lighten(item: DriveItem, original: Blob) {
    const over = item.kind === 'image' ? PREVIEW_PHOTO_OVER : item.kind === 'video' ? PREVIEW_VIDEO_OVER : Infinity
    if (isDemo || offline || item.size <= over || item.preview || item.forwarded || !item.editable) return
    if (!drive.attachPreview || lightened.has(item.id)) return
    lightened.add(item.id)
    lightening = lightening
      .then(async () => {
        const current = items.get(item.id)
        if (!current || current.preview) return
        const file = new File([original], current.name, { type: mimeOf(current.mime, current.name) })
        const next = await drive.attachPreview!(current, file)
        if (!next || !items.has(next.id)) return
        items.set(next.id, next)
        persist()
      })
      .catch(() => {}) // 못 만들어도 보는 데는 지장이 없습니다.
  }

  /** order 는 옆으로 넘길 때의 순서, from 은 넘겨 온 방향 */
  function preview(item: DriveItem, order: number[] = visible().map((i) => i.id), from = 0) {
    const abort = new AbortController()
    const body = h('div', { className: 'body' })
    let url = ''
    let loadedFile: File | null = null
    const save = h(
      'button',
      {
        className: 'primary',
        disabled: offline,
        onclick: () => {
          // 이미 받아 둔 파일은 바로 공유 창을 엽니다.
          if (loadedFile) return void share([loadedFile]).catch((e) => (body.textContent = explain(e)))
          close() // 진행 상황이 창 뒤에 가려지지 않게 합니다.
          download([item])
        },
      },
      '다운로드',
    )
    // 미리보기를 닫고 선택 메뉴와 같은 작업을 이 파일 하나에 합니다.
    const manage = (label: string, run: () => void, className = '') =>
      h('button', { className, disabled: offline || locked(), onclick: () => (close(), run()) }, label)
    // 옆 파일: 사라진 것은 건너뜁니다.
    const neighbor = (delta: number) => {
      for (let i = order.indexOf(item.id) + delta; i >= 0 && i < order.length; i += delta) {
        const next = items.get(order[i])
        if (next && !next.trashed) return next
      }
    }
    const step = (delta: number) => {
      const next = neighbor(delta)
      if (!next) return
      dialog.close()
      dialog.remove()
      preview(next, order, delta)
    }
    const arrow = (delta: number, text: string, label: string) =>
      h('button', { className: `step ${delta < 0 ? 'prev' : 'next'}`, 'aria-label': label, hidden: !neighbor(delta), onclick: () => step(delta) }, text)
    const position = h('p', { className: 'position' }, order.length > 1 ? `${order.indexOf(item.id) + 1} / ${order.length}` : '')
    const dialog = h(
      'dialog',
      { className: `preview${item.kind === 'image' || item.kind === 'video' ? ' viewer' : ''}${from ? (from > 0 ? ' from-right' : ' from-left') : ''}` },
      h('h2', {}, item.name),
      position,
      h('div', { className: 'stage' }, body, arrow(-1, '‹', '이전 파일'), arrow(1, '›', '다음 파일')),
      item.note && item.kind !== 'note' ? h('p', { className: 'caption' }, item.note) : null,
      h(
        'div',
        { className: 'row manage' },
        manage('폴더로 이동', () => move([item], [])),
        manage('이름 바꾸기', () => rename(item)),
        manage('삭제', () => remove([item]), 'danger'),
      ),
      h(
        'div',
        { className: 'row end' },
        h('button', { onclick: () => close() }, '닫기'),
        save,
      ),
    )
    dialog.onclose = () => {
      document.removeEventListener('keydown', keys)
      abort.abort()
      const playing = body.querySelector('video')
      if (playing) (playing.removeAttribute('src'), playing.load()) // 닫은 뒤에는 더 받지 않습니다.
      // 빨리 넘기면 그림을 읽는 중일 수 있어 잠깐 뒤에 지웁니다.
      const old = url
      if (old) setTimeout(() => URL.revokeObjectURL(old), 1000)
    }
    // 버튼이 사라지면 초점이 창 밖으로 나가므로 문서에서 받습니다.
    const keys = (e: KeyboardEvent) => {
      // 영상·음악 위에서는 화살표가 앞뒤로 감기입니다. 위에 다른 창이 있으면 넘기지 않습니다.
      const target = e.target as Element
      if (!dialog.open || target.closest('video, audio, input, textarea') || target.closest('dialog:not(.preview)')) return
      if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'ArrowRight') step(1)
    }
    document.addEventListener('keydown', keys)
    let touch: { x: number; y: number } | null = null
    dialog.addEventListener('touchstart', (e) => {
      const t = e.touches[0]
      const target = e.target as Element
      const media = target.closest('video, audio')
      // 글·PDF 는 옆으로 밀어 볼 수 있고, 영상 아래쪽은 재생 막대라서 넘기지 않습니다.
      const taken = target.closest('pre, .pages') || (media && t.clientY > media.getBoundingClientRect().bottom - 70)
      touch = e.touches.length === 1 && !taken ? { x: t.clientX, y: t.clientY } : null
    }, { passive: true })
    dialog.addEventListener('touchend', (e) => {
      if (!touch) return
      const dx = e.changedTouches[0].clientX - touch.x
      const dy = e.changedTouches[0].clientY - touch.y
      touch = null
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2) step(dx < 0 ? 1 : -1)
    })
    const close = openDialog(dialog)

    const type = previewType(item)
    if (type === 'note') return body.replaceChildren(h('pre', {}, item.note))
    const say = (text: string) => body.replaceChildren(h('p', {}, `${formatSize(item.size)}. ${text}`))
    const needsNetwork = () => say('인터넷에 연결하면 열 수 있습니다.')
    if (offline && type !== 'image' && type !== 'video') return needsNetwork()
    if (!type) return say('이 형식은 앱에서 열 수 없습니다. 다운로드해서 열어 주세요.')
    const tooBig = item.size > PREVIEW_LIMITS[type] * 1024 * 1024
    const sayTooBig = () => say('커서 미리볼 수 없습니다. 다운로드해서 열어 주세요.')
    if (tooBig && type !== 'image' && type !== 'video') return sayTooBig()

    let report = (text: string) => void (body.textContent = text)
    const load = () => {
      report('불러오는 중…')
      return content(item, {
        signal: abort.signal,
        onProgress: (d, t) => report(`불러오는 중… ${Math.round((d / (t || 1)) * 100)}%`),
      })
    }
    const failed = () => say('이 기기에서 열 수 없는 형식이거나 손상된 파일입니다. 다운로드해서 다른 앱으로 열어 주세요.')

    async function show(retried = false) {
      const blob = await load()
      if (abort.signal.aborted) return
      if (!blob) return needsNetwork()
      if (type === 'video') keepFrame(item, blob)
      if (savesByShare()) {
        loadedFile = shareable(item, blob)
        save.disabled = false
      }
      if (type === 'pdf') {
        body.textContent = 'PDF를 여는 중…'
        const { renderPdf } = await import('./pdf.ts')
        return renderPdf(blob, body, abort.signal).catch((e) => {
          if (abort.signal.aborted) return
          if ((e as Error).name === 'PasswordException') say('암호가 걸린 PDF입니다. 다운로드해서 열어 주세요.')
          else failed()
        })
      }
      if (type === 'text') {
        const text = decodeText(new Uint8Array(await blob.slice(0, TEXT_SHOWN).arrayBuffer()))
        const rest = blob.size > TEXT_SHOWN ? '\n\n… 이어지는 내용은 다운로드해서 확인하세요.' : ''
        return body.replaceChildren(h('pre', {}, text + rest))
      }
      if (url) URL.revokeObjectURL(url)
      url = URL.createObjectURL(blob)
      const el =
        type === 'image' ? h('img', { src: url, alt: item.name })
        : type === 'video' ? h('video', { src: url, controls: true, playsInline: true, preload: 'metadata' })
        : h('audio', { src: url, controls: true })
      el.onerror = async () => {
        // 저장해 둔 사진이 깨졌으면 버리고 한 번 새로 받습니다.
        if (type === 'image' && !retried && !offline && !isDemo) {
          await removePhoto(item.id)
          return run(true)
        }
        failed()
      }
      body.replaceChildren(el)
    }
    const run = (retried = false) =>
      show(retried).catch((e) => {
        if (!abort.signal.aborted) body.textContent = explain(e)
      })
    const streaming = type === 'video' && !offline && !!drive.range && canStream() && item.size > STREAM_OVER
    function play(poster: string) {
      const video = h('video', { src: streamUrl(item.id), controls: true, autoplay: true, playsInline: true, poster })
      video.onerror = () => {
        if (abort.signal.aborted) return
        if (tooBig) say('바로 재생하지 못했습니다. 다운로드해서 열어 주세요.')
        else run() // 다 받아서 다시 시도합니다.
      }
      body.replaceChildren(video)
      video.play().catch(() => {}) // 자동 재생이 막히면 재생 버튼을 누르면 됩니다.
    }
    /** 사진·영상은 작은 화질을 먼저 보여 주고, 원본은 원할 때 받습니다. */
    async function quick() {
      if (type === 'image') {
        const saved = isDemo ? undefined : await loadPhoto(item.id)
        if (saved || item.size <= QUICK_SKIP) return run()
      }
      body.replaceChildren('불러오는 중…')
      // 함께 올려 둔 가벼운 미리보기가 있으면 그것부터 보여줍니다.
      const light = !offline && item.preview && drive.preview ? await drive.preview(item).catch(() => null) : null
      const small =
        light ??
        (offline ? null : await drive.thumbnail(item, true).catch(() => null)) ??
        (isDemo ? undefined : await loadThumb(item.id).then((b) => (b?.size ? b : undefined)))
      if (abort.signal.aborted) return
      if (!small) return offline ? needsNetwork() : streaming ? play('') : tooBig ? sayTooBig() : run()
      url = URL.createObjectURL(small)
      const size = formatSize(item.size)
      const full = h(
        'button',
        {
          className: 'full',
          disabled: offline || (tooBig && !streaming),
          onclick: () => {
            if (streaming) return play(url)
            full.disabled = true
            report = (text) => void (full.textContent = text)
            run()
          },
        },
        tooBig && !streaming ? `원본(${size})은 다운로드해서 열어 주세요`
        : type === 'video' ? `▶ 영상 재생 (${size})`
        : `원본 보기 (${size})`,
      )
      body.replaceChildren(
        light?.type.startsWith('video/')
          ? h('video', { className: 'low', src: url, autoplay: true, muted: true, loop: true, playsInline: true, controls: true })
          : h('img', { className: 'low', src: url, alt: item.name }),
        full,
      )
    }
    if (type === 'image' || type === 'video') quick()
    else run()
  }

  async function logOut() {
    if (isDemo) return location.reload()
    const ok = await ask({ title: '로그아웃할까요?', message: '이 브라우저의 로그인 정보를 지웁니다.', ok: '로그아웃' })
    if (ok === null) return
    loading.abort()
    try {
      await drive.logOut()
      clearTimeout(saveTimer)
      saveTimer = -1 // 지운 뒤에 다시 저장하지 않게
      await clearOfflineData()
      localStorage.removeItem(DRAFTS)
      localStorage.removeItem(FULL_SYNCED)
      onFolder('')
      location.reload()
    } catch (e) {
      saveTimer = 0
      toast(`로그아웃하지 못했습니다. ${explain(e)}`)
      refresh()
    }
  }

  // ── 끌어다 놓기 ──
  let depth = 0
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return
    depth++
    drop.textContent = `놓으면 ${folder || '최상위'}에 올립니다`
    drop.hidden = false
  })
  window.addEventListener('dragleave', (e) => {
    if (hasFiles(e) && --depth <= 0) drop.hidden = true
  })
  window.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault()
  })
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    depth = 0
    drop.hidden = true
    // 폴더를 끌어오면 크기 0인 항목이 되어 걸러집니다.
    upload([...e.dataTransfer!.files])
  })

  // 연결 상태가 바뀌면 알려 주고, 돌아오면 다시 불러옵니다.
  window.addEventListener('online', () => {
    if (offline) location.reload()
    else if (!isDemo) refresh()
  })
  document.addEventListener('visibilitychange', syncAll)
  window.setInterval(syncAll, 60_000)

  // 휴대폰에서는 머리글이 두 줄이라, 선택 막대가 그 아래에 붙도록 높이를 알려 줍니다.
  const header = root.querySelector('header')!
  new ResizeObserver(() => root.style.setProperty('--header', `${header.offsetHeight}px`)).observe(header)

  // 저장 공간이 부족해도 브라우저가 로그인 정보를 함부로 지우지 않게 요청합니다.
  if (!isDemo) navigator.storage?.persist?.().catch(() => {})

  window.addEventListener('offline', () => toast('인터넷 연결이 끊겼습니다.'))

  render()
  window.scrollTo(0, 0) // 로그인 화면에서 내려가 있던 위치를 되돌립니다.
  // 방금 전체를 받았으면 다시 열 때는 새 파일만 확인합니다. 매번 전부 받으면 요청이 제한됩니다.
  const last = Number(localStorage.getItem(FULL_SYNCED))
  if (cached.length && last) {
    // 한 번 다 받아 뒀으면 새 파일만 확인합니다. 전체 비교는 때가 되면 뒤에서 조용히 합니다.
    fullSyncedAt = last
    loaded = true
    syncNew()
    migrateDrafts()
  } else refresh()
}
