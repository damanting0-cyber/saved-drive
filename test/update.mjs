// 새 버전이 배포되면, 하던 일이 없을 때 알아서 새로고침되는지 확인합니다.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, normalize } from 'node:path'

const require = createRequire(import.meta.url)
let playwright
try {
  playwright = require('playwright')
} catch {
  playwright = require(`${process.env.PLAYWRIGHT_DIR ?? '/opt/node22/lib/node_modules'}/playwright`)
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' }
let version = 1
const server = createServer(async (req, res) => {
  const path = normalize(new URL(req.url, 'http://x').pathname)
  try {
    let body = await readFile(join('dist', path === '/' ? 'index.html' : path))
    // 배포를 흉내 냅니다: 서비스 워커 내용이 바뀝니다.
    if (path === '/sw.js') body = `${body}\n// ${version}`
    res.writeHead(200, { 'content-type': TYPES[extname(path === '/' ? '.html' : path) || '.html'] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404).end()
  }
}).listen(4182)

const browser = await playwright.chromium.launch()
try {
  const page = await browser.newPage()
  await page.goto('http://localhost:4182/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.getByText('계정 없이 먼저 둘러보기').click()
  await page.locator('.folder', { hasText: '업무' }).getByRole('button').click()
  const deploy = () => {
    version++
    return page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  }
  const marked = () => page.evaluate(() => window.marker === true)

  // 설정 창이 열려 있으면 닫을 때까지 기다립니다.
  await page.evaluate(() => (window.marker = true))
  await page.getByRole('button', { name: '설정' }).click()
  await deploy()
  await page.waitForTimeout(2500)
  assert.equal(await marked(), true, '작업 중에는 새로고침하지 않아야 함')

  await page.getByRole('button', { name: '완료' }).click()
  await page.waitForFunction(() => window.marker !== true, null, { timeout: 10_000 })
  // 보던 폴더로 돌아옵니다.
  await page.locator('.crumbs', { hasText: '업무' }).waitFor()
  console.log('자동 새로고침 확인 통과')
} finally {
  await browser.close()
  server.close()
}
