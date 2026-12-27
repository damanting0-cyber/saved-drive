import { h } from './dom.ts'
import { showError } from './errors.ts'
import { leave } from './ui.ts'
import { formatSize, type TransferOptions } from './drive.ts'

/** 받은 뒤 사용자가 한 번 더 눌러야 끝나는 일(아이폰의 공유 창). 취소하면 false */
export interface Finish {
  label: string
  run: () => Promise<boolean>
}

/** 업로드·다운로드를 순서대로 처리하고 진행률을 보여줍니다. */
export function createTransfers() {
  const list = h('ul', {})
  const panel = h('aside', { className: 'transfers', hidden: true, 'aria-label': '전송 목록' }, list)
  let queue = Promise.resolve()
  let active = 0

  window.addEventListener('beforeunload', (e) => {
    if (active) e.preventDefault()
  })

  function add(label: string, run: (opts: TransferOptions) => Promise<Finish | void>) {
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
        const finish = await run({
          signal: abort.signal,
          onProgress: (done, total) => {
            bar.value = total ? done / total : 0
            status.textContent = `${formatSize(done)} / ${formatSize(total)}`
          },
        })
        bar.value = 1
        if (finish) {
          status.textContent = `다 받았습니다. ‘${finish.label}’을 눌러 주세요.`
          button.textContent = '닫기'
          button.onclick = remove
          const save = h('button', { className: 'primary', onclick: () => finish.run().then(
            (ok) => ok && remove(),
            (e) => showError(status, e, (t) => `실패: ${t}`),
          ) }, finish.label)
          row.append(save)
          return
        }
        status.textContent = '완료'
        setTimeout(remove, 2500)
      } catch (e) {
        if (abort.signal.aborted) return remove()
        showError(status, e, (t) => `실패: ${t}`)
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
