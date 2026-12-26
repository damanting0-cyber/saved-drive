import { h } from './dom.ts'
import { leave } from './ui.ts'
import { formatSize, type TransferOptions } from './drive.ts'

/** 업로드·다운로드를 순서대로 처리하고 진행률을 보여줍니다. */
export function createTransfers() {
  const list = h('ul', {})
  const panel = h('aside', { className: 'transfers', hidden: true, 'aria-label': '전송 목록' }, list)
  let queue = Promise.resolve()
  let active = 0

  window.addEventListener('beforeunload', (e) => {
    if (active) e.preventDefault()
  })

  function add(label: string, run: (opts: TransferOptions) => Promise<void>, explain: (e: unknown) => string) {
    const abort = new AbortController()
    const bar = h('progress', { max: 1, value: 0 })
    const status = h('small', {}, '대기 중')
    const button = h('button', { className: 'link', onclick: () => abort.abort() }, '취소')
    const row = h('li', {}, h('span', { className: 'name' }, label), button, bar, status)
    list.append(row)
    panel.classList.remove('closing')
    panel.hidden = false
    active++

    const remove = () =>
      leave(row, () => {
        row.remove()
        panel.hidden = !list.childElementCount
      })

    queue = queue.then(async () => {
      try {
        abort.signal.throwIfAborted()
        status.textContent = '전송 중'
        await run({
          signal: abort.signal,
          onProgress: (done, total) => {
            bar.value = total ? done / total : 0
            status.textContent = `${formatSize(done)} / ${formatSize(total)}`
          },
        })
        bar.value = 1
        status.textContent = '완료'
        setTimeout(remove, 2500)
      } catch (e) {
        if (abort.signal.aborted) return remove()
        status.textContent = `실패: ${explain(e)}`
        row.classList.add('failed')
        button.textContent = '닫기'
        button.onclick = remove
      } finally {
        active--
      }
    })
  }

  return { panel, add }
}
