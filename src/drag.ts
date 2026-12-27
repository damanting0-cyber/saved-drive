/**
 * 꾹 누른 채 끌어 옮기기. 폴더 위에 잠깐 머물면 그 안으로 들어가고, 놓는 곳으로 옮깁니다.
 * 놓을 수 있는 곳은 data-path 가 있는 요소(폴더 줄, 위치, 뒤로 버튼)입니다.
 */
export interface DragStart {
  node: EventTarget // 처음 누른 요소. 화면이 바뀌어도 터치 이벤트는 여기로 옵니다.
  touch: boolean
  x: number
  y: number
}

export interface DragOptions {
  label: string
  allowed: (path: string) => boolean
  open: (path: string) => void
  drop: (path: string | null) => void // null 은 폴더가 아닌 곳에 놓음
}

const OPEN_AFTER = 700
const EDGE = 110

export function drag({ node, touch, x, y }: DragStart, { label, allowed, open, drop }: DragOptions) {
  const ghost = document.body.appendChild(document.createElement('div'))
  ghost.className = 'drag-ghost'
  ghost.textContent = label
  document.documentElement.classList.add('dragging')
  let at = { x, y }
  let target: Element | null = null
  let spring = 0
  let moved = false

  const place = () => (ghost.style.translate = `${at.x}px ${at.y}px`)
  const under = () => {
    const el = document.elementFromPoint(at.x, at.y)?.closest('[data-path]') ?? null
    return el && allowed((el as HTMLElement).dataset.path!) ? el : null
  }
  const aim = () => {
    const next = moved ? under() : null
    if (next === target) return
    target?.classList.remove('drop-target')
    target = next
    target?.classList.add('drop-target')
    clearTimeout(spring)
    if (target) {
      const path = (target as HTMLElement).dataset.path!
      spring = window.setTimeout(() => open(path), OPEN_AFTER)
    }
  }
  // 화면 위아래 끝에 가져가면 목록이 넘어갑니다.
  const scroller = window.setInterval(() => {
    const step = !moved ? 0 : at.y < EDGE ? -12 : at.y > innerHeight - EDGE ? 12 : 0
    if (step) scrollBy(0, step)
    aim()
  }, 30)

  const move = (px: number, py: number) => {
    moved ||= Math.hypot(px - x, py - y) > 10
    at = { x: px, y: py }
    place()
    aim()
  }
  const end = (dropped: boolean) => {
    const path = dropped ? ((under() as HTMLElement | null)?.dataset.path ?? null) : null
    clearInterval(scroller)
    clearTimeout(spring)
    target?.classList.remove('drop-target')
    ghost.remove()
    document.documentElement.classList.remove('dragging')
    for (const [type, handler] of listeners) (touch ? node : window).removeEventListener(type, handler)
    if (dropped && moved) drop(path)
  }
  const listeners: [string, (e: Event) => void][] = touch
    ? [
        ['touchmove', (e) => {
          e.preventDefault() // 끄는 동안에는 화면이 밀리지 않게
          const t = (e as TouchEvent).touches[0]
          move(t.clientX, t.clientY)
        }],
        ['touchend', (e) => (e.preventDefault(), end(true))],
        ['touchcancel', () => end(false)],
      ]
    : [
        ['mousemove', (e) => move((e as MouseEvent).clientX, (e as MouseEvent).clientY)],
        ['mouseup', () => end(true)],
      ]
  for (const [type, handler] of listeners) (touch ? node : window).addEventListener(type, handler, { passive: false })
  place()
}
