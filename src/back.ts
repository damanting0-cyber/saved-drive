// 뒤로가기(밀어서 뒤로 가기 포함): 열린 창이 있으면 창을 닫고, 아니면 이전 폴더로 갑니다.
interface State {
  folder: string
  n: number // 앱 안에서 되돌아갈 수 있는 횟수
  overlay?: boolean // 창이 떠 있는 동안 끼워 둔 기록
}

export function watchBack(start: string, go: (folder: string) => void) {
  const state = () => history.state as State | null
  const dialogs = () => [...document.querySelectorAll<HTMLDialogElement>('dialog[open]:not(.closing)')]
  let ignore = false // 우리가 부른 back()

  history.scrollRestoration = 'manual'
  // 새로고침이면 기록이 남아 있습니다. 처음이면 상위 폴더들을 거쳐 온 것처럼 쌓습니다.
  if (state()?.folder !== start || state()?.overlay) {
    history.replaceState({ folder: '', n: 0 } satisfies State, '')
    const parts = start ? start.split('/') : []
    parts.forEach((_, i) => history.pushState({ folder: parts.slice(0, i + 1).join('/'), n: i + 1 } satisfies State, ''))
  }

  const pushOverlay = () => {
    const s = state()
    if (s && !s.overlay) history.pushState({ ...s, n: s.n + 1, overlay: true } satisfies State, '')
  }
  new MutationObserver(() => {
    if (dialogs().length) return pushOverlay()
    // 창을 닫자마자 다른 창이 뜰 수 있어 잠깐 기다렸다가 끼워 둔 기록을 뺍니다.
    setTimeout(() => {
      if (dialogs().length || ignore || !state()?.overlay) return
      ignore = true
      history.back()
    }, 300)
  }).observe(document.body, { childList: true })

  window.addEventListener('popstate', (e) => {
    if (ignore) return void (ignore = false)
    window.dispatchEvent(new Event('app:back')) // 사용자가 뒤로 갔을 때만 팝업을 닫습니다.
    const open = dialogs()
    if (open.length) {
      const top = open[open.length - 1]
      top.dispatchEvent(new Event('cancel', { cancelable: true }))
      // 아래에 창이 더 있거나 닫을 수 없는 진행 창이면 다시 끼워 둡니다.
      if (open.length > 1 || top.classList.contains('progress')) pushOverlay()
      return
    }
    const s = e.state as State | null
    if (s) go(s.folder)
  })

  return {
    push(folder: string) {
      const s = state()
      if (!s || (s.folder === folder && !s.overlay)) return
      if (s.overlay) history.replaceState({ folder, n: s.n } satisfies State, '')
      else history.pushState({ folder, n: s.n + 1 } satisfies State, '')
    },
    canGoBack: () => (state()?.n ?? 0) > 0,
  }
}
