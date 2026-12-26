// 새 버전이 배포되면 알아서 새로고침합니다. 하던 일이 있으면 끝날 때까지 기다립니다.
const RESUME = 'saved-drive-resume'
const CHECK_EVERY = 60_000

export interface Resume {
  folder: string
  demo: boolean
}

/** 새로고침해도 보던 곳으로 돌아오도록 남겨 둔 위치 */
export function takeResume(): Resume | null {
  try {
    const value = sessionStorage.getItem(RESUME)
    sessionStorage.removeItem(RESUME)
    return value ? JSON.parse(value) : null
  } catch {
    return null
  }
}

/** 지금 새로고침하면 사용자가 하던 일이 사라지는지 */
function busy(): boolean {
  // 전송, 열린 창·메뉴, 선택, 로그인 중간 단계
  if (
    document.querySelector(
      'dialog[open], .menu, .transfers:not([hidden]), .actions:not([hidden]), .qr, input[type=password], input[autocomplete=one-time-code]',
    )
  ) {
    return true
  }
  return [...document.querySelectorAll<HTMLInputElement>('input:not([type=checkbox]):not([type=file])')].some((i) => i.value)
}

export function watchForUpdates(where: () => Resume) {
  if (!('serviceWorker' in navigator)) return
  const workers = navigator.serviceWorker
  // 처음 설치할 때는 바뀐 것이 없으므로 새로고침하지 않습니다.
  let controlled = !!workers.controller
  let waiting = 0

  const reload = () => {
    if (busy()) return
    clearInterval(waiting)
    try {
      sessionStorage.setItem(RESUME, JSON.stringify(where()))
    } catch {
      // 위치를 못 남겨도 새로고침은 합니다.
    }
    location.reload()
  }

  workers.addEventListener('controllerchange', () => {
    if (!controlled) return void (controlled = true)
    clearInterval(waiting)
    waiting = window.setInterval(reload, 1000)
    reload()
  })

  workers.register('./sw.js', { updateViaCache: 'none' }).then((registration) => {
    const check = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) registration.update().catch(() => {})
    }
    setInterval(check, CHECK_EVERY)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    check()
  })
}
