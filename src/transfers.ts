import { h } from './dom.ts'
import { showError } from './errors.ts'
import { createMeter } from './speed.ts'
import { leave, openDialog } from './ui.ts'
import { formatSize, type TransferOptions } from './drive.ts'

/** 받은 뒤 사용자가 한 번 더 눌러야 끝나는 일(아이폰의 공유 창). 취소하면 false */
export interface Finish {
  label: string
  run: () => Promise<boolean>
}

/**
 * 올리기·받기·옮기기·지우기의 진행 상황. 화면을 막지 않고 작은 상자에 남은 개수만 보여주며,
 * 상자를 누르면 하나씩 볼 수 있습니다.
 */
export function createTransfers() {
  const list = h('ul', {})
  const panel = h('div', { className: 'transfers', 'aria-label': '작업 목록' }, list)
  let queue = Promise.resolve()
  let close: (() => void) | null = null

  const badge = h('button', { className: 'activity', hidden: true, 'aria-haspopup': 'dialog', onclick: open })

  function open() {
    const dialog = h(
      'dialog',
      { className: 'sheet jobs', 'aria-label': '작업' },
      h('div', { className: 'sheet-head' }, h('h2', {}, '작업'), h('button', { className: 'link', onclick: () => close?.() }, '닫기')),
      panel,
    )
    const shut = openDialog(dialog)
    close = () => ((close = null), shut())
    dialog.addEventListener('close', () => (close = null))
  }

  function update() {
    const rows = [...list.children] as HTMLElement[]
    const left = rows.reduce((sum, row) => sum + Number(row.dataset.left), 0)
    const waiting = rows.some((row) => row.classList.contains('waiting'))
    const failed = rows.some((row) => row.classList.contains('failed'))
    badge.hidden = !rows.length
    badge.classList.toggle('running', left > 0)
    badge.classList.toggle('failed', failed && !left)
    badge.textContent = left ? `${left}개` : waiting ? '저장' : failed ? '실패' : '✓'
    badge.setAttribute('aria-label', `작업 ${left || waiting || failed ? badge.textContent : '끝남'}`)
    if (!rows.length) close?.()
  }

  window.addEventListener('beforeunload', (e) => {
    if (badge.classList.contains('running')) e.preventDefault()
  })

  function row(label: string, onCancel: () => void) {
    const bar = h('progress', { max: 1, value: 0 })
    const status = h('small', {}, '대기 중')
    const button = h('button', { className: 'link', onclick: onCancel }, '취소')
    const el = h('li', { 'data-left': 1 }, h('span', { className: 'name' }, label), button, bar, status)
    list.append(el)
    update()
    const remove = () => leave(el, () => (el.remove(), update()))
    const settle = (left: number) => ((el.dataset.left = String(left)), update())
    const fail = (e: unknown) => {
      showError(status, e, (t) => `실패: ${t}`)
      el.classList.add('failed')
      button.textContent = '닫기'
      button.onclick = remove
      settle(0)
    }
    return { el, bar, status, button, remove, settle, fail }
  }

  function add(label: string, run: (opts: TransferOptions) => Promise<Finish | void>) {
    const abort = new AbortController()
    const { el, bar, status, button, remove, settle, fail } = row(label, () => abort.abort())
    queue = queue.then(async () => {
      try {
        abort.signal.throwIfAborted()
        status.textContent = '전송 중'
        const meter = createMeter()
        // 텔레그램이 말없이 기다리게 할 때가 있어, 진행이 멈추면 알려 줍니다.
        let moved = Date.now()
        let text = status.textContent ?? ''
        const show = (next: string) => {
          moved = Date.now()
          status.textContent = text = next
        }
        const watch = setInterval(() => {
          if (Date.now() - moved > 5000) status.textContent = `${text} · 텔레그램 응답 기다리는 중`
        }, 1000)
        const finish = await run({
          signal: abort.signal,
          onPreview: (done, total) => {
            bar.classList.add('pre') // 원본과 구별되게 가늘게
            bar.value = total ? done / total : 0
            show(bar.value >= 0.5 ? '미리보기 올리는 중' : '미리보기 만드는 중')
          },
          onProgress: (done, total) => {
            bar.value = total ? done / total : 0
            const speed = meter(done, total)
            show(`${formatSize(done)} / ${formatSize(total)}`
              + (speed && done < total ? ` · ${formatSize(speed.rate)}/s · ${speed.remaining} 남음` : ''))
          },
        }).finally(() => clearInterval(watch))
        bar.value = 1
        if (finish) {
          status.textContent = `다 받았습니다. ‘${finish.label}’을 눌러 주세요.`
          button.textContent = '닫기'
          button.onclick = remove
          const save = h('button', { className: 'primary', onclick: () => finish.run().then(
            (ok) => ok && remove(),
            (e) => showError(status, e, (t) => `실패: ${t}`),
          ) }, finish.label)
          el.append(save)
          el.classList.add('waiting')
          return settle(0)
        }
        status.textContent = '완료'
        settle(0)
        setTimeout(remove, 2500)
      } catch (e) {
        if (abort.signal.aborted) return remove()
        fail(e)
      }
    })
  }

  /** 여러 파일을 하나씩 처리하는 일(옮기기·지우기). 취소하면 signal 이 켜집니다. */
  function task(label: string, total: number) {
    const abort = new AbortController()
    const { bar, status, button, remove, settle, fail } = row(label, () => {
      abort.abort()
      button.disabled = true
    })
    const meter = createMeter()
    const step = (done: number) => {
      bar.value = total ? done / total : 0
      const speed = meter(done, total)
      status.textContent = `${done} / ${total}`
        + (speed && done < total ? ` · 초당 ${speed.rate.toFixed(1)}개 · ${speed.remaining} 남음` : '')
      settle(total - done)
    }
    step(0)
    return {
      signal: abort.signal,
      update: step,
      done(message = `${total} / ${total}`) {
        bar.value = 1
        button.hidden = true
        status.textContent = message
        settle(0)
        setTimeout(remove, 2500)
      },
      fail,
    }
  }

  return { badge, add, task }
}
