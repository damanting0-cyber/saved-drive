// 아이폰은 키보드가 올라와도 화면 높이가 그대로라 아래쪽 창과 버튼이 가려집니다.
// 가려진 높이를 CSS 변수(--kb, --vv-top)로 알려 줘 UI를 그만큼 올립니다.

/** 키보드가 화면 아래를 가린 높이. 주소창 변화나 확대는 키보드로 보지 않습니다. */
export function keyboardInset(layoutHeight: number, visibleHeight: number, offsetTop: number, scale: number): number {
  const hidden = layoutHeight - visibleHeight - offsetTop
  return scale > 1.01 || layoutHeight - visibleHeight < 100 ? 0 : Math.max(0, Math.round(hidden))
}

export function followKeyboard() {
  const view = window.visualViewport
  if (!view) return
  const root = document.documentElement
  let open = false
  const update = () => {
    const inset = keyboardInset(root.clientHeight, view.height, view.offsetTop, view.scale)
    root.style.setProperty('--kb', `${inset}px`)
    root.style.setProperty('--vv-top', `${inset ? Math.round(view.offsetTop) : 0}px`)
    root.classList.toggle('keyboard', inset > 0)
    // 창 밖의 입력칸(로그인 화면)은 키보드 위로 끌어올립니다.
    if (inset && !open) {
      const field = document.activeElement
      if (field instanceof HTMLInputElement && field.closest('.login')) {
        requestAnimationFrame(() => field.scrollIntoView({ block: 'center', behavior: 'smooth' }))
      }
    }
    open = inset > 0
  }
  view.addEventListener('resize', update)
  view.addEventListener('scroll', update)
  update()
}
