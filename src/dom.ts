// 작은 DOM 도우미. 사용자 데이터는 항상 텍스트 노드로만 넣습니다(innerHTML 사용 안 함).
import { leave, openDialog } from './ui.ts'

type Child = Node | string | null | false | undefined

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & Record<string, unknown> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined) continue
    if (key.startsWith('aria-') || key.startsWith('data-') || key === 'role') el.setAttribute(key, String(value))
    else (el as unknown as Record<string, unknown>)[key] = value
  }
  el.append(...children.filter((c): c is Node | string => !!c || c === ''))
  return el
}

/** 확인·입력 대화상자. 취소하면 null */
export function ask(opts: {
  title: string
  message?: string
  value?: string
  ok: string
  danger?: boolean
  input?: string
  /** 누르면 입력칸을 채우는 후보 [값, 이름] */
  choices?: [string, string][]
}) {
  return new Promise<string | null>((resolve) => {
    const input = opts.input
      ? h('input', { type: opts.input, value: opts.value ?? '', 'aria-label': opts.title, autocomplete: 'off' })
      : null
    const dialog = h('dialog', { className: 'ask' })
    const form = h(
      'form',
      { method: 'dialog' },
      h('h2', {}, opts.title),
      opts.message ? h('p', {}, opts.message) : null,
      input && opts.choices?.length
        ? h(
            'div',
            { className: 'choices' },
            ...opts.choices.map(([value, text]) =>
              h('button', { type: 'button', onclick: () => (input.value = value) }, text),
            ),
          )
        : null,
      input,
      h(
        'div',
        { className: 'row end' },
        h('button', { type: 'button', onclick: () => close() }, '취소'),
        h('button', { className: opts.danger ? 'danger' : 'primary', value: 'ok' }, opts.ok),
      ),
    )
    dialog.append(form)
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok' ? (input?.value ?? '') : null))
    const close = openDialog(dialog)
    form.onsubmit = (e) => {
      e.preventDefault()
      close('ok')
    }
    if (!opts.choices?.length) input?.select()
  })
}

export function toast(message: string) {
  const el = h('div', { className: 'toast', role: 'status' }, message)
  document.querySelector('.toast')?.remove()
  document.body.append(el)
  setTimeout(() => leave(el, () => el.remove()), 5000)
}
