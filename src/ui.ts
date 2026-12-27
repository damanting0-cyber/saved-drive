import type { DragStart } from './drag.ts'
// 팝업 메뉴, 설정 조각처럼 여러 곳에서 쓰는 화면 부품.
import { h } from './dom.ts'

/** 애니메이션이 끝난 뒤 요소를 치웁니다. 애니메이션을 끈 경우에도 바로 끝납니다. */
export function leave(el: HTMLElement, done: () => void) {
  if (el.classList.contains('closing')) return
  el.classList.add('closing')
  Promise.allSettled(el.getAnimations().map((a) => a.finished)).then(done)
}

/** 닫힐 때도 애니메이션이 나오는 대화상자. 바깥을 누르거나 Esc로 닫힙니다. */
export function openDialog(dialog: HTMLDialogElement) {
  const close = (value = '') => leave(dialog, () => dialog.close(value))
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault()
    close()
  })
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
  })
  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
  return close
}

/** 옆으로 넘치는 쪽만 흐리게 합니다. 끝까지 밀면 그쪽은 또렷해집니다. */
export function fadeEdges(el: Element) {
  el.classList.toggle('fade-left', el.scrollLeft > 1)
  el.classList.toggle('fade-right', el.scrollWidth - el.clientWidth - el.scrollLeft > 1)
}
let sizes: ResizeObserver | null = null
export function scrollFade<T extends HTMLElement>(el: T): T {
  sizes ??= new ResizeObserver((entries) => entries.forEach((e) => fadeEdges(e.target)))
  el.classList.add('scroll-x')
  el.addEventListener('scroll', () => fadeEdges(el), { passive: true })
  sizes.observe(el)
  return el
}

/**
 * 꾹 누르면(마우스는 오른쪽 클릭도) 그 줄의 체크박스를 켭니다. 이미 고른 줄을 꾹 누르면 끌기를 시작합니다.
 * 고르는 중(.selecting)에는 줄을 누르면 열지 않고 고르거나 뺍니다. 폴더 그림을 누르면 들어갑니다.
 */
export function longPressSelect(list: HTMLElement, grab: (start: DragStart) => void) {
  let timer = 0
  let held = false // 방금 꾹 눌렀으면 손을 뗄 때의 클릭은 무시합니다.
  let press: DragStart | null = null
  const boxOf = (target: EventTarget | null) =>
    (target as Element).closest('li')?.querySelector<HTMLInputElement>('input[type=checkbox]')
  const pick = (box: HTMLInputElement) => {
    if (box.disabled || box.checked) return
    box.click()
    navigator.vibrate?.(10)
  }
  const cancel = () => (clearTimeout(timer), (press = null))
  const hold = () => {
    const start = press
    cancel()
    const box = start && boxOf(start.node)
    if (!start || !box) return
    held = true
    if (box.checked && !box.disabled) {
      navigator.vibrate?.(10)
      grab(start)
    } else pick(box)
  }
  let touching = false
  list.addEventListener('pointerdown', (e) => {
    cancel()
    held = false
    touching = e.pointerType !== 'mouse'
    if (e.button || !e.target) return
    press = { node: e.target, touch: touching, x: e.clientX, y: e.clientY }
    timer = window.setTimeout(hold, 450)
  })
  // 사파리는 누르기 시작할 때 걸어 둔 것이 있어야 끄는 중에 화면 밀기를 막을 수 있습니다.
  list.addEventListener('touchstart', (e) => e.target!.addEventListener('touchmove', () => {}, { passive: false }), { passive: true })
  list.addEventListener('pointermove', (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancel()
  })
  list.addEventListener('pointerup', cancel)
  list.addEventListener('pointercancel', cancel)
  list.addEventListener('contextmenu', (e) => {
    const box = boxOf(e.target)
    if (!box) return
    e.preventDefault()
    if (touching) return hold() // 안드로이드가 먼저 알려 주면 그때 처리합니다.
    cancel()
    held = true
    pick(box)
  })
  list.addEventListener(
    'click',
    (e) => {
      const target = e.target as Element
      if (target.matches('input')) return
      const ignore = held && e.detail > 0
      held = false
      if (!ignore && (!list.classList.contains('selecting') || target.closest('li.folder .thumb'))) return
      e.preventDefault()
      e.stopPropagation()
      if (!ignore) boxOf(target)?.click()
    },
    true,
  )
}

const openMenus = new WeakMap<HTMLElement, () => void>()

/** 버튼 옆에 뜨는 상자. 열려 있을 때 버튼을 다시 누르면 닫힙니다. */
export function popover(anchor: HTMLElement, box: HTMLElement) {
  const opened = openMenus.get(anchor)
  if (opened) return opened()
  const abort = new AbortController()
  const close = (refocus = true) => {
    abort.abort()
    openMenus.delete(anchor)
    anchor.setAttribute('aria-expanded', 'false')
    if (refocus) anchor.focus({ preventScroll: true })
    leave(box, () => box.remove())
  }
  document.body.append(box)
  openMenus.set(anchor, close)
  anchor.setAttribute('aria-expanded', 'true')

  const a = anchor.getBoundingClientRect()
  const left = Math.max(8, Math.min(a.right - box.offsetWidth, innerWidth - box.offsetWidth - 8))
  const above = a.bottom + box.offsetHeight + 8 > innerHeight && a.top > box.offsetHeight + 8
  box.style.left = `${left}px`
  box.style.top = `${above ? a.top - box.offsetHeight - 6 : a.bottom + 6}px`
  box.style.transformOrigin = above ? 'bottom right' : 'top right'

  const { signal } = abort
  const outside = (e: Event) => {
    if (!box.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(false)
  }
  document.addEventListener('pointerdown', outside, { signal })
  // 목록이 다시 그려지며 생기는 스크롤로는 닫지 않고, 손으로 넘길 때만 닫습니다.
  document.addEventListener('wheel', outside, { signal, passive: true })
  document.addEventListener('touchmove', outside, { signal, passive: true })
  document.addEventListener('keydown', (e) => e.key === 'Escape' && close(), { signal })
  window.addEventListener('resize', () => close(false), { signal })
  window.addEventListener('app:back', () => close(false), { signal })
  return close
}

/** 브라우저 기본 선택창 대신 사이트 안에 뜨는 메뉴 */
export function popupMenu<T extends string>(
  anchor: HTMLElement,
  label: string,
  options: [T, string][],
  current: T,
  pick: (value: T) => void,
) {
  const menu = h('div', { className: 'menu', role: 'menu', 'aria-label': label })
  const items = options.map(([value, text]) =>
    h(
      'button',
      {
        role: 'menuitemradio',
        'aria-checked': value === current,
        onclick: () => {
          close?.()
          pick(value)
        },
      },
      text,
    ),
  )
  menu.append(...items)
  menu.onkeydown = (e) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    items[(i + step + items.length) % items.length].focus()
  }
  const close = popover(anchor, menu)
  if (close) items[Math.max(0, options.findIndex(([v]) => v === current))]?.focus({ preventScroll: true })
}

/** 여러 값 중 하나를 고르는 나란한 버튼 */
export function segmented<T extends string>(label: string, options: [T, string][], current: T, pick: (value: T) => void) {
  const group = h('div', { className: 'segmented', role: 'radiogroup', 'aria-label': label })
  group.style.setProperty('--count', String(options.length))
  group.style.setProperty('--index', String(options.findIndex(([v]) => v === current)))
  options.forEach(([value, text], index) => {
    const button = h(
      'button',
      {
        type: 'button',
        role: 'radio',
        'aria-checked': value === current,
        onclick: () => {
          group.style.setProperty('--index', String(index))
          group.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === button)))
          pick(value)
        },
      },
      text,
    )
    group.append(button)
  })
  return h('div', { className: 'setting' }, h('span', {}, label), group)
}

export function toggle(label: string, on: boolean, change: (on: boolean) => void) {
  const input = h('input', { type: 'checkbox', className: 'switch', role: 'switch', checked: on, onchange: () => change(input.checked) })
  return h('label', { className: 'setting row-setting' }, h('span', {}, label), input)
}
