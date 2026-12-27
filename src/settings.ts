// 화면 설정. 이 브라우저에만 저장합니다.
export interface Settings {
  view: 'list' | 'grid'
  sort: 'date' | 'name' | 'size'
  reverse: boolean
  folders: 'top' | 'bottom' | 'mixed' // 정렬할 때 폴더 자리
  tile: 'small' | 'medium' | 'large'
  theme: 'auto' | 'light' | 'dark'
  info: boolean
  flat: boolean // 하위 폴더까지 풀어서 한 목록으로
  motion: boolean
  blur: boolean
}

export const DEFAULTS: Settings = {
  view: 'list',
  sort: 'date',
  reverse: false,
  folders: 'top',
  tile: 'medium',
  theme: 'auto',
  info: true,
  flat: false,
  motion: true,
  blur: true,
}

const KEY = 'saved-drive-settings'

/** 저장된 값 중 형식이 맞는 것만 씁니다. */
export function parseSettings(text: string | null): Settings {
  const out = { ...DEFAULTS }
  const choices = {
    view: ['list', 'grid'],
    sort: ['date', 'name', 'size'],
    folders: ['top', 'bottom', 'mixed'],
    tile: ['small', 'medium', 'large'],
    theme: ['auto', 'light', 'dark'],
  } as Record<string, string[]>
  try {
    for (const [key, value] of Object.entries(JSON.parse(text ?? '{}') ?? {})) {
      if (!Object.hasOwn(DEFAULTS, key)) continue
      const ok = choices[key] ? choices[key].includes(value as string) : typeof value === 'boolean'
      if (ok) Object.assign(out, { [key]: value })
    }
  } catch {
    // 깨진 값은 버리고 기본값을 씁니다.
  }
  return out
}

export function loadSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(KEY))
  } catch {
    return { ...DEFAULTS }
  }
}

/** 화면에 적용하고 저장합니다. */
export function applySettings(s: Settings) {
  const root = document.documentElement
  root.dataset.theme = s.theme
  root.dataset.tile = s.tile
  const dark = s.theme === 'dark' || (s.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#1a202c' : '#ffffff')
  root.classList.toggle('no-motion', !s.motion)
  root.classList.toggle('no-blur', !s.blur)
  root.classList.toggle('no-info', !s.info)
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // 저장할 수 없어도 이번 화면에는 적용됩니다.
  }
}
