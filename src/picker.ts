// 폴더를 직접 눌러 들어가며 옮길 곳을 고르는 창, 그리고 진행 상황 창.
import { childFolders, cleanFolder } from './drive.ts'
import { ask, h } from './dom.ts'
import { leave, openDialog } from './ui.ts'

/** 고른 폴더 경로('' 는 최상위). 취소하면 null */
export function pickFolder(all: string[], start: string, blocked: (path: string) => boolean): Promise<string | null> {
  const folders = [...all]
  let path = blocked(start) ? '' : start
  let result: string | null = null

  return new Promise((resolve) => {
    const crumbs = h('nav', { className: 'crumbs', 'aria-label': '옮길 위치' })
    const list = h('ul', { className: 'folder-list' })
    const here = h('button', { className: 'primary' }, '여기로 이동')
    const go = (next: string) => {
      path = next
      render()
    }
    function render() {
      const parts = path ? path.split('/') : []
      crumbs.replaceChildren(h('button', { className: 'link', onclick: () => go('') }, '전체'))
      parts.forEach((part, i) =>
        crumbs.append('/', h('button', { className: 'link', onclick: () => go(parts.slice(0, i + 1).join('/')) }, part)),
      )
      crumbs.scrollLeft = crumbs.scrollWidth
      const children = childFolders(folders, path)
        .map((name) => [name, path ? `${path}/${name}` : name])
        .filter(([, full]) => !blocked(full))
      list.replaceChildren(
        ...children.map(([name, full]) =>
          h('li', {}, h('button', { onclick: () => go(full) }, h('span', { className: 'name' }, name), h('span', { 'aria-hidden': 'true' }, '›'))),
        ),
      )
      if (!children.length) list.append(h('li', { className: 'empty' }, '하위 폴더가 없습니다.'))
    }
    async function create() {
      const name = cleanFolder((await ask({ title: '새 폴더', input: 'text', ok: '만들기' })) ?? '')
      if (!name) return
      const next = path ? `${path}/${name}` : name
      if (blocked(next)) return
      folders.push(next) // 실제 폴더는 옮긴 파일이 들어가면서 생깁니다.
      go(next)
    }
    const dialog = h(
      'dialog',
      { className: 'sheet picker', 'aria-label': '폴더로 이동' },
      h('div', { className: 'sheet-head' }, h('h2', {}, '폴더로 이동'), h('button', { className: 'link', onclick: () => close() }, '취소')),
      crumbs,
      list,
      h('div', { className: 'row end' }, h('button', { onclick: create }, '새 폴더'), here),
    )
    dialog.addEventListener('close', () => resolve(result))
    render()
    const close = openDialog(dialog)
    here.onclick = () => {
      result = path
      close()
    }
  })
}

/** 끝날 때까지 닫을 수 없는 진행 창 */
export function progressDialog(label: string, total: number) {
  const text = h('p', { role: 'status' }, `${label} 중… 0 / ${total}`)
  const bar = h('progress', { max: total, value: 0 })
  const dialog = h('dialog', { className: 'ask progress', 'aria-label': `${label} 중` }, text, bar)
  dialog.addEventListener('cancel', (e) => e.preventDefault())
  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
  return {
    update(done: number) {
      text.textContent = `${label} 중… ${done} / ${total}`
      bar.value = done
    },
    async close(completed: boolean) {
      // 마지막 숫자(N / N)가 보이도록 잠깐 둡니다.
      if (completed) await new Promise((r) => setTimeout(r, 400))
      leave(dialog, () => dialog.close())
    },
  }
}
