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

const openMenus = new WeakMap<HTMLElement, () => void>()

/** 브라우저 기본 선택창 대신 사이트 안에 뜨는 메뉴 */
export function popupMenu<T extends string>(
  anchor: HTMLElement,
  label: string,
  options: [T, string][],
  current: T,
  pick: (value: T) => void,
) {
  // 열려 있을 때 다시 누르면 닫습니다.
  const opened = openMenus.get(anchor)
  if (opened) return opened()
  const menu = h('div', { className: 'menu', role: 'menu', 'aria-label': label })
  const abort = new AbortController()
  const close = (refocus = true) => {
    abort.abort()
    openMenus.delete(anchor)
    anchor.setAttribute('aria-expanded', 'false')
    if (refocus) anchor.focus({ preventScroll: true })
    leave(menu, () => menu.remove())
  }
  for (const [value, text] of options) {
    menu.append(
      h(
        'button',
        {
          role: 'menuitemradio',
          'aria-checked': value === current,
          onclick: () => {
            close()
            pick(value)
          },
        },
        text,
      ),
    )
  }
  document.body.append(menu)
  openMenus.set(anchor, close)
  anchor.setAttribute('aria-expanded', 'true')

  const a = anchor.getBoundingClientRect()
  const left = Math.max(8, Math.min(a.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))
  const above = a.bottom + menu.offsetHeight + 8 > innerHeight && a.top > menu.offsetHeight + 8
  menu.style.left = `${left}px`
  menu.style.top = `${above ? a.top - menu.offsetHeight - 6 : a.bottom + 6}px`
  menu.style.transformOrigin = above ? 'bottom right' : 'top right'

  const items = [...menu.querySelectorAll('button')]
  items[options.findIndex(([v]) => v === current)]?.focus({ preventScroll: true })
  const { signal } = abort
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!menu.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(false)
    },
    { signal },
  )
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' || e.key === 'Tab') return close()
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
      if (!step) return
      e.preventDefault()
      const i = items.indexOf(document.activeElement as HTMLButtonElement)
      items[(i + step + items.length) % items.length].focus()
    },
    { signal },
  )
  window.addEventListener('resize', () => close(false), { signal })
  window.addEventListener('scroll', () => close(false), { signal, passive: true })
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
