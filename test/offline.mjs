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
        const open = indexedDB.open('saved-drive-cache', 2)
        open.onupgradeneeded = () => {
          for (const name of ['snapshot', 'thumbs', 'photos']) open.result.createObjectStore(name)
        }
        open.onsuccess = () => {
          const tx = open.result.transaction(['snapshot', 'photos'], 'readwrite')
          const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
          tx.objectStore('photos').put({ blob: new Blob([png], { type: 'image/png' }), usedAt: 1 }, 2)
          const photo = (id, name) => ({ id, kind: 'image', name, folder: '', note: '', size: 70, date: 0, mime: 'image/png', forwarded: false, editable: true })
          const item = { id: 1, kind: 'note', name: '비행기 안 메모', folder: '', note: '오프라인 본문', size: 10, date: 0, mime: 'text/plain', forwarded: false, editable: true }
          tx.objectStore('snapshot').put({ account: { name: '나', premium: false }, items: [item, { ...item, id: 4, name: '여행', folder: '여행', marker: true }, photo(2, '본 사진.png'), photo(3, '안 본 사진.png')], savedAt: Date.now() }, 'latest')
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
  await page.getByRole('button', { name: '닫기' }).click()

  await page.locator('.files .name', { hasText: /^본 사진/ }).click()
  await page.locator('dialog.preview img').waitFor()
  await page.getByRole('button', { name: '닫기' }).click()
  await page.locator('.files .name', { hasText: '안 본 사진' }).click()
  await page.getByText('인터넷에 연결하면 열 수 있습니다').waitFor()

  // 로그인해 둔 상태로 다시 열면, 연결을 기다리지 않고 목록부터 보여줍니다.
  await page.evaluate(() => localStorage.setItem('saved-drive-api', JSON.stringify({ apiId: 1, apiHash: 'x' })))
  await context.routeWebSocket(/telegram/, () => {}) // 연결이 끝나지 않는 상황
  await context.setOffline(false) // 돌아오면 앱이 스스로 새로고침합니다.
  await page.getByText('비행기 안 메모').waitFor()
  await page.getByText('최신 목록을 확인하는 중…').waitFor()
  assert.equal(await page.locator('.login').count(), 0)
  // 보던 폴더는 다시 열어도 그대로입니다.
  await page.locator('li.folder .open').click()
  await page.reload()
  await page.locator('.crumbs').getByRole('button', { name: '여행' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('오프라인 확인 통과')
} finally {
  await browser.close()
  await server.close()
}
