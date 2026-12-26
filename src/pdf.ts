// PDF 미리보기. 용량이 커서 PDF를 처음 열 때만 불러옵니다.
// 구형 사파리에서도 동작하는 legacy 빌드를 씁니다.
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.min.mjs'
import PdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker'
import { h } from './dom.ts'

const MAX_PAGES = 200

/** 화면에 보이는 쪽만 그려 휴대폰 메모리를 아낍니다. */
export async function renderPdf(blob: Blob, body: HTMLElement, signal: AbortSignal) {
  GlobalWorkerOptions.workerPort ??= new PdfWorker()
  const base = new URL('./pdf/', document.baseURI).href
  const task = getDocument({
    data: await blob.arrayBuffer(),
    cMapUrl: `${base}cmaps/`, // 글꼴이 안 담긴 한글 PDF에 필요합니다.
    wasmUrl: `${base}wasm/`, // 스캔 문서의 그림 형식을 풉니다.
  })
  signal.addEventListener('abort', () => void task.destroy(), { once: true })
  const pdf = await task.promise
  if (signal.aborted) return

  const pages = h('div', { className: 'pages' })
  const first = (await pdf.getPage(1)).getViewport({ scale: 1 })
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const holder = entry.target as HTMLElement
        if (entry.isIntersecting) draw(holder)
        else holder.replaceChildren() // 멀어진 쪽은 비웁니다.
      }
    },
    { root: pages, rootMargin: '100% 0%' },
  )
  signal.addEventListener('abort', () => observer.disconnect(), { once: true })

  const busy = new WeakSet<HTMLElement>()
  async function draw(holder: HTMLElement) {
    if (busy.has(holder) || holder.firstChild) return
    busy.add(holder)
    try {
      const page = await pdf.getPage(Number(holder.dataset.page))
      const base = page.getViewport({ scale: 1 })
      const scale = (holder.clientWidth / base.width) * Math.min(devicePixelRatio, 2)
      const viewport = page.getViewport({ scale })
      const canvas = h('canvas', { width: viewport.width, height: viewport.height })
      holder.style.aspectRatio = `${base.width} / ${base.height}`
      await page.render({ canvas, viewport }).promise
      holder.replaceChildren(canvas)
    } catch {
      if (!signal.aborted) holder.textContent = '이 쪽은 그릴 수 없습니다.'
    } finally {
      busy.delete(holder)
    }
  }

  for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n++) {
    const holder = h('div', { className: 'page', 'data-page': n })
    holder.style.aspectRatio = `${first.width} / ${first.height}`
    pages.append(holder)
  }
  if (pdf.numPages > MAX_PAGES) pages.append(h('p', {}, `${MAX_PAGES}쪽까지만 보입니다. 다운로드해서 열어 주세요.`))
  body.replaceChildren(pages)
  pages.querySelectorAll('.page').forEach((p) => observer.observe(p))
}
