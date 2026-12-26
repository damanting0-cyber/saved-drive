// 빌드한 앱을 한 번 연 뒤 인터넷을 끊어도 열리고, 저장해 둔 목록이 보이는지 확인합니다.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { preview } from 'vite'

const require = createRequire(import.meta.url)
let playwright
try {
  playwright = require('playwright')
} catch {
  playwright = require(`${process.env.PLAYWRIGHT_DIR ?? '/opt/node22/lib/node_modules'}/playwright`)
}

const server = await preview({ preview: { port: 4180 }, logLevel: 'error' })
const browser = await playwright.chromium.launch()
try {
  const context = await browser.newContext()
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('http://localhost:4180/')
  await page.getByRole('heading', { name: '처음 한 번만 준비' }).waitFor()
  await page.evaluate(() => navigator.serviceWorker.ready)

  // 계정 연결 상태를 흉내 내어 저장해 둔 목록을 넣습니다.
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('saved-drive-cache', 1)
        open.onupgradeneeded = () => {
          open.result.createObjectStore('snapshot')
          open.result.createObjectStore('thumbs')
        }
        open.onsuccess = () => {
          const tx = open.result.transaction('snapshot', 'readwrite')
          const item = { id: 1, kind: 'note', name: '비행기 안 메모', folder: '', note: '오프라인 본문', size: 10, date: 0, mime: 'text/plain', forwarded: false, editable: true }
          tx.objectStore('snapshot').put({ account: { name: '나', premium: false }, items: [item], savedAt: Date.now() }, 'latest')
          tx.oncomplete = () => resolve(open.result.close())
          tx.onerror = () => reject(tx.error)
        }
      }),
  )

  await context.setOffline(true)
  await page.reload()
  await page.getByText('오프라인입니다.').waitFor()
  assert.equal(await page.getByRole('button', { name: '업로드' }).isDisabled(), true)
  await page.getByText('비행기 안 메모').click()
  await page.getByText('오프라인 본문').waitFor()
  assert.deepEqual(errors, [])
  console.log('오프라인 확인 통과')
} finally {
  await browser.close()
  await server.close()
}
