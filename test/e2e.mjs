// 빌드 결과를 띄우고 체험 모드에서 주요 흐름을 확인합니다. (npm run build 후 npm run e2e)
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

const server = await preview({ preview: { port: 4178 }, logLevel: 'error' })
// UTF-8 로케일이 아니면 헤드리스 크로미움이 한글 다운로드 이름을 버립니다.
const browser = await playwright.chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
const shots = process.env.SHOTS
const errors = []
/** 선택한 파일의 ⋯ 메뉴에서 작업을 고릅니다. */
const act = async (target, name) => {
  await target.locator('.actions').getByRole('button', { name, exact: true }).click()
}
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 860 } })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto('http://localhost:4178/')
  await page.getByRole('heading', { name: '처음 한 번만 준비' }).waitFor()
  if (shots) await page.screenshot({ path: `${shots}/login.png` })
  await page.getByText('계정 없이 먼저 둘러보기').click()
  await page.getByText('장보기 목록').waitFor()

  await page.locator('input[type=file]').setInputFiles({ name: '<b>새파일</b>.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') })
  await page.locator('.files .name', { hasText: '<b>새파일</b>.txt' }).waitFor()

  await page.getByLabel('장보기 목록 선택').dispatchEvent('click')
  await act(page, '폴더로 이동')
  await page.locator('dialog.picker').getByRole('button', { name: '새 폴더' }).click()
  await page.locator('dialog.ask input').fill('생활/메모')
  await page.getByRole('button', { name: '만들기' }).click()
  await page.getByRole('button', { name: '여기로 이동' }).click()
  await page.getByText('1개를 ‘생활/메모’ 폴더로 옮겼습니다.').waitFor()
  await page.locator('.folder .name', { hasText: '생활' }).waitFor()

  // 평소에는 체크박스가 없고, 꾹 누르면 고르기가 시작됨. 고르는 중에는 눌러서 고르고 뺌
  const row = (name) => page.locator('.files li', { hasText: name }).getByRole('button')
  const box = (name) => page.locator('.files li', { hasText: name }).locator('input')
  assert.equal(await page.locator('.files.selecting').count(), 0)
  await row('생활').click({ delay: 700 })
  assert.equal(await box('생활').isChecked(), true)
  await row('업무').click()
  assert.equal(await box('업무').isChecked(), true)
  await row('업무').click()
  await row('생활').click()
  assert.equal(await page.locator('.files.selecting').count(), 0)

  // 고른 것을 다시 꾹 누르고 끌면 폴더 위에서 들어가지고, 놓은 곳으로 옮겨짐
  const center = async (locator) => {
    const b = await locator.boundingBox()
    return [b.x + b.width / 2, b.y + b.height / 2]
  }
  const dragTo = async (from, to, wait) => {
    await page.mouse.move(...(await center(from)))
    await page.mouse.down()
    await page.waitForTimeout(600)
    await page.mouse.move(...(await center(to)), { steps: 5 })
    await page.waitForTimeout(wait)
  }
  assert.equal(await page.locator('.crumbs').isVisible(), false) // 처음에는 위치 표시가 없음
  await row('업무').click({ delay: 700 })
  // 선택 중 폴더 그림을 누르면 들어감
  await page.locator('.files li', { hasText: '생활' }).locator('.thumb').click()
  await page.locator('.folder .name', { hasText: '메모' }).waitFor()
  assert.equal(await page.locator('.files.selecting').count(), 0)
  await page.locator('.crumbs').getByRole('button', { name: '전체' }).click()
  await row('업무').click({ delay: 700 })
  await dragTo(row('업무'), page.locator('.folder', { hasText: '생활' }), 1000)
  await page.locator('.folder .name', { hasText: '메모' }).waitFor() // 생활 안으로 들어감
  await page.mouse.up()
  await page.getByText('1개를 ‘생활/메모’ 폴더로 옮겼습니다.').waitFor() // 놓은 자리의 폴더로
  await page.locator('.folder', { hasText: '메모' }).getByRole('button').click()
  await page.locator('.folder .name', { hasText: '업무' }).waitFor()
  // 되돌려 놓기: 위치의 '전체' 위에 바로 놓음
  await row('업무').click({ delay: 700 })
  await dragTo(row('업무'), page.locator('.crumbs').getByRole('button', { name: '전체' }), 100)
  await page.mouse.up()
  await page.locator('.folder .name', { hasText: '업무' }).waitFor({ state: 'detached' })
  await page.locator('.crumbs').getByRole('button', { name: '전체' }).click()
  await page.locator('.folder .name', { hasText: '업무' }).waitFor()

  // 그래프를 눌러 종류 고르기: 폴더 구조는 그대로
  await page.locator('.bar span[data-kind=image]').click()
  assert.deepEqual(await page.locator('.files li .name').allInnerTexts(), ['사진'])
  await page.locator('.folder', { hasText: '사진' }).getByRole('button').click()
  await page.locator('.folder', { hasText: '여행' }).getByRole('button').click()
  await page.getByText('제주도_한라산.jpg').waitFor()
  assert.equal(await page.locator('.files li').count(), 2)
  await page.locator('.bar span[data-kind=image]').click()
  await page.locator('.crumbs').getByRole('button', { name: '전체' }).click()

  await page.getByRole('button', { name: '검색 열기' }).click()
  await page.getByRole('searchbox').fill('계약서')
  assert.equal(await page.locator('.files li').count(), 1)
  await page.getByRole('button', { name: '검색어 지우기' }).isVisible()
  await page.getByRole('button', { name: '검색 열기' }).click() // 다시 누르면 닫힘
  await page.getByRole('searchbox').waitFor({ state: 'hidden' })

  await page.locator('.folder', { hasText: '업무' }).getByRole('button').click()
  await page.getByRole('button', { name: '폴더 작업' }).click()
  await page.getByText('폴더 이름 바꾸기', { exact: true }).click()
  await page.locator('dialog input').fill('회사')
  await page.getByRole('button', { name: '바꾸기', exact: true }).click()
  await page.locator('.crumbs', { hasText: '회사' }).waitFor()
  assert.equal(await page.locator('.files li').count(), 3)
  // 밖으로 나오면 목록이 왼쪽에서 들어옵니다.
  await page.locator('.crumbs').getByRole('button', { name: '전체' }).click()
  const start = await page.locator('.content').evaluate((el) => el.getAnimations()[0]?.effect.getKeyframes()[0].translate)
  assert.match(start ?? '', /^-/)

  await page.getByLabel('백업_노트북.zip 선택').dispatchEvent('click')
  await act(page, '삭제')
  await page.getByText('1개를 휴지통으로 옮겼습니다.').waitFor()
  assert.equal(await page.getByLabel('백업_노트북.zip 선택').count(), 0)
  // 휴지통: 복원, 다시 버린 뒤 영구 삭제
  await page.getByRole('button', { name: '설정' }).click()
  await page.getByRole('button', { name: '휴지통 (1개)' }).click()
  await page.locator('dialog.trash').getByRole('button', { name: '복원', exact: true }).click()
  await page.getByText('휴지통이 비어 있습니다.').waitFor()
  await page.locator('dialog.trash').getByRole('button', { name: '완료' }).click()
  await page.locator('dialog.trash').waitFor({ state: 'detached' })
  await page.getByLabel('백업_노트북.zip 선택').dispatchEvent('click')
  await act(page, '삭제')
  await page.getByLabel('백업_노트북.zip 선택').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '설정' }).click()
  await page.getByRole('button', { name: '휴지통 (1개)' }).click()
  await page.getByRole('button', { name: '휴지통 비우기' }).click()
  await page.locator('dialog.ask').getByRole('button', { name: '영구 삭제' }).click()
  await page.getByText('휴지통이 비어 있습니다.').waitFor()
  await page.locator('dialog.trash').getByRole('button', { name: '완료' }).click()
  await page.locator('dialog.trash').waitFor({ state: 'detached' })

  // 정렬은 사이트 안의 팝업으로
  await page.getByRole('button', { name: '정렬', exact: true }).click()
  await page.getByRole('radio', { name: '이름순' }).click()
  await page.getByRole('button', { name: '정렬', exact: true }).click()
  assert.equal(await page.locator('select').count(), 0)
  await page.locator('.menu').waitFor({ state: 'detached' })

  // 다시 누르면 닫힘
  await page.getByRole('button', { name: '정렬', exact: true }).click()
  await page.getByRole('radio', { name: '이름순', checked: true }).waitFor()
  await page.getByRole('button', { name: '정렬', exact: true }).click()
  await page.locator('.menu').waitFor({ state: 'detached' })

  // 이름을 바꿔도 확장자는 유지
  await page.getByLabel('<b>새파일</b>.txt 선택').dispatchEvent('click')
  await act(page, '이름 바꾸기')
  await page.locator('dialog input').fill('바뀐파일')
  await page.getByRole('button', { name: '바꾸기', exact: true }).click()
  await page.locator('.files .name', { hasText: '바뀐파일.txt' }).waitFor()

  // 필터 중인 종류를 모두 지우면 필터가 풀림
  await page.locator('.legend').getByRole('button', { name: /^메모/ }).click()
  await page.locator('.folder', { hasText: '생활' }).getByRole('button').click()
  await page.locator('.folder', { hasText: '메모' }).getByRole('button').click()
  await page.getByLabel('장보기 목록 선택').dispatchEvent('click')
  await act(page, '삭제')
  await page.getByText('1개를 휴지통으로 옮겼습니다.').waitFor()
  await page.locator('.crumbs').getByRole('button', { name: '전체' }).click()
  await page.locator('.folder .name', { hasText: '회사' }).waitFor()

  // 설정: 바둑판, 어두운 테마, 새로고침해도 유지
  await page.getByRole('button', { name: '폴더 풀어 보기' }).click()
  assert.equal(await page.locator('li.folder').count(), 0) // 폴더 없이 파일만
  await page.getByRole('button', { name: '폴더로 나눠 보기' }).click()
  await page.locator('li.folder').first().waitFor()
  await page.getByRole('button', { name: '바둑판으로 보기' }).click()
  assert.equal(await page.locator('.menu').count(), 0) // 고르는 창 없이 바로 바뀜
  await page.getByRole('button', { name: '설정' }).click()
  await page.getByRole('radio', { name: '어둡게' }).click()
  await page.waitForTimeout(600)
  if (shots) await page.screenshot({ path: `${shots}/settings.png` })
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.files.grid').count(), 1)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('saved-drive-settings')).theme), 'dark')

  // 폴더 선택: 이름 바꾸기, 이동(안의 파일 포함), 삭제(파일은 남김)
  await page.getByLabel('회사 폴더 선택').dispatchEvent('click')
  await act(page, '이름 바꾸기')
  await page.locator('dialog.ask input').fill('직장')
  await page.getByRole('button', { name: '바꾸기', exact: true }).click()
  await page.getByLabel('직장 폴더 선택').dispatchEvent('click')
  await act(page, '폴더로 이동')
  await page.locator('.folder-list').getByRole('button', { name: '사진' }).click()
  await page.getByRole('button', { name: '여기로 이동' }).click()
  await page.getByText(/폴더로 옮겼습니다/).waitFor()
  await page.getByLabel('직장 폴더 선택').waitFor({ state: 'detached' })
  await page.locator('.folder', { hasText: '사진' }).getByRole('button').click()
  assert.match(await page.locator('.folder', { hasText: '직장' }).innerText(), /3개/)
  await page.getByLabel('직장 폴더 선택').dispatchEvent('click')
  await act(page, '삭제')
  await page.locator('dialog.ask').getByRole('button', { name: '삭제' }).click()
  await page.getByText('폴더 1개를 삭제했습니다.').waitFor()
  await page.locator('.files .name', { hasText: '계약서_초안.docx' }).waitFor()
  await page.locator('.crumbs').getByRole('button', { name: '전체' }).click()

  // 새 폴더 만들기: 파일 개수는 그대로, 지우면 사라짐
  const total = await page.locator('.total span').innerText()
  await page.getByRole('button', { name: '추가' }).click()
  await page.getByRole('menuitem', { name: '새 폴더' }).click()
  await page.locator('dialog.ask input').fill('빈폴더')
  await page.getByRole('button', { name: '만들기' }).click()
  await page.getByLabel('빈폴더 폴더 선택').dispatchEvent('click')
  assert.equal(await page.locator('.total span').innerText(), total)
  await act(page, '삭제')
  await page.locator('dialog.ask').getByRole('button', { name: '삭제' }).click()
  await page.getByLabel('빈폴더 폴더 선택').waitFor({ state: 'detached' })

  // 미리보기: PDF와 EUC-KR 텍스트
  const maker = await browser.newPage()
  await maker.setContent('<h1>첫 쪽 한글</h1><p style="break-before:page">둘째 쪽</p>')
  const pdf = await maker.pdf()
  await maker.close()
  await page.locator('input[type=file]').setInputFiles([
    { name: '문서.pdf', mimeType: 'application/pdf', buffer: pdf },
    { name: '옛날.txt', mimeType: 'text/plain', buffer: Buffer.from([0xc7, 0xd1, 0xb1, 0xdb]) },
  ])
  await page.locator('.files .name', { hasText: '문서.pdf' }).click()
  await page.locator('dialog.preview canvas').first().waitFor({ timeout: 15_000 })
  assert.equal(await page.locator('dialog.preview .page').count(), 2)
  if (shots) await page.screenshot({ path: `${shots}/pdf.png` })
  await page.getByRole('button', { name: '닫기' }).click()
  await page.locator('dialog.preview').waitFor({ state: 'detached' })
  await page.locator('.files .name', { hasText: '옛날.txt' }).click()
  await page.locator('dialog.preview pre', { hasText: '한글' }).waitFor()
  await page.getByRole('button', { name: '닫기' }).click()
  await page.locator('dialog.preview').waitFor({ state: 'detached' })

  // 큰 사진은 작은 화질 먼저, 원본은 버튼으로
  const tiny = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  await page.locator('input[type=file]').setInputFiles({ name: '큰사진.png', mimeType: 'image/png', buffer: Buffer.concat([tiny, Buffer.alloc(700_000)]) })
  await page.locator('.files .name', { hasText: '큰사진.png' }).click()
  await page.locator('dialog.preview img.low').waitFor()
  await page.getByRole('button', { name: /원본 보기/ }).click()
  await page.locator('dialog.preview img:not(.low)').waitFor()
  // 옆 파일로 넘겼다가 돌아오기
  const title = await page.locator('dialog.preview h2').textContent()
  const next = page.getByRole('button', { name: '다음 파일' })
  const [there, back] = (await next.isVisible()) ? ['ArrowRight', 'ArrowLeft'] : ['ArrowLeft', 'ArrowRight']
  await page.keyboard.press(there)
  await page.locator('dialog.preview h2', { hasText: title }).waitFor({ state: 'detached' })
  await page.keyboard.press(back)
  await page.locator('dialog.preview h2', { hasText: title }).waitFor()
  assert.equal(await page.locator('dialog.preview').count(), 1)
  await page.getByRole('button', { name: '닫기' }).click()
  await page.locator('dialog.preview').waitFor({ state: 'detached' })

  // 썸네일 없는 영상은 한 장면을 뽑아 보여줌
  const clip = await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 160, height: 90 })
    const ctx = canvas.getContext('2d')
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm' })
    const chunks = []
    recorder.ondataavailable = (e) => chunks.push(e.data)
    recorder.start()
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `hsl(${i * 9} 80% 50%)`
      ctx.fillRect(0, 0, 160, 90)
      await new Promise((r) => setTimeout(r, 40))
    }
    await new Promise((r) => ((recorder.onstop = r), recorder.stop()))
    return [...new Uint8Array(await new Blob(chunks).arrayBuffer())]
  })
  await page.locator('input[type=file]').setInputFiles({ name: '짧은영상.webm', mimeType: 'video/webm', buffer: Buffer.from(clip) })
  await page.locator('.files li', { hasText: '짧은영상.webm' }).locator('.thumb img').waitFor({ timeout: 15_000 })

  // 검색에 폴더도 나오고, ✕를 누르면 원래 목록으로
  const names = () => page.locator('.files .name').allInnerTexts()
  const before = await names()
  await page.getByRole('button', { name: '검색 열기' }).click()
  await page.getByRole('searchbox').fill('여행')
  await page.getByLabel('여행 폴더 선택').waitFor()
  await page.getByRole('button', { name: '검색어 지우기' }).click()
  assert.deepEqual(await names(), before)
  // 폴더 위치: 아래
  await page.getByRole('button', { name: '정렬', exact: true }).click()
  await page.getByRole('radio', { name: '아래' }).click()
  await page.getByRole('button', { name: '정렬', exact: true }).click()
  await page.locator('.files li:last-child.folder').waitFor()
  await page.locator('.sort-panel').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '정렬', exact: true }).click()
  await page.getByRole('radio', { name: '위' }).click()
  await page.getByRole('button', { name: '정렬', exact: true }).click()
  await page.locator('.files li:first-child.folder').waitFor()

  // 파일을 열면 이름 바꾸기·삭제 가능
  await page.locator('.files .name', { hasText: '옛날.txt' }).click()
  await page.locator('dialog.preview').getByRole('button', { name: '이름 바꾸기' }).click()
  await page.locator('dialog.ask input').fill('새이름')
  await page.getByRole('button', { name: '바꾸기', exact: true }).click()
  await page.locator('.files .name', { hasText: '새이름.txt' }).click()
  await page.locator('dialog.preview').getByRole('button', { name: '삭제' }).click()
  await page.locator('.files .name', { hasText: '새이름.txt' }).waitFor({ state: 'detached' })

  // 뒤로가기: 창을 먼저 닫고, 다음에 이전 폴더로
  await page.locator('.folder', { hasText: '업무' }).or(page.locator('.folder', { hasText: '사진' })).first().getByRole('button').click()
  await page.locator('button.back').waitFor()
  await page.getByRole('button', { name: '설정' }).click()
  await page.waitForTimeout(100)
  await page.goBack()
  await page.locator('dialog').waitFor({ state: 'detached' })
  assert.equal(await page.locator('button.back').isVisible(), true)
  await page.goBack()
  await page.locator('button.back').waitFor({ state: 'hidden' })
  // 창을 닫기 버튼으로 닫아도 기록이 쌓이지 않음
  await page.locator('.folder').first().getByRole('button').click()
  await page.getByRole('button', { name: '설정' }).click()
  await page.getByRole('button', { name: '완료' }).click()
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '뒤로' }).click()
  await page.locator('button.back').waitFor({ state: 'hidden' })

  const downloading = page.waitForEvent('download')
  await page.evaluate(() => delete window.showSaveFilePicker)
  await page.getByLabel('플레이리스트_드라이브.mp3 선택').dispatchEvent('click')
  await act(page, '다운로드')
  assert.equal((await downloading).suggestedFilename(), '플레이리스트_드라이브.mp3')

  if (shots) {
    await page.waitForTimeout(3000)
    await page.screenshot({ path: `${shots}/drive.png` })
    await page.setViewportSize({ width: 390, height: 800 })
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${shots}/mobile.png` })
    await page.getByRole('button', { name: '설정' }).click()
    await page.getByRole('radio', { name: '밝게' }).click()
    await page.waitForTimeout(700)
    await page.screenshot({ path: `${shots}/mobile-settings.png` })
    await page.getByRole('button', { name: '완료' }).click()
    await page.locator('dialog').waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, '모바일 가로 넘침')
  }
  // 키보드가 올라오면 창이 그 위로 올라감 (화면 높이가 줄어든 것을 흉내 냄)
  const typing = await browser.newContext({ ...playwright.devices['iPhone 13'] })
  await typing.addInitScript(() => {
    const view = Object.assign(new EventTarget(), { height: 0, offsetTop: 0, scale: 1 })
    Object.defineProperty(view, 'height', { get: () => document.documentElement.clientHeight - (window.kb ?? 0) })
    Object.defineProperty(window, 'visualViewport', { value: view })
  })
  const keys = await typing.newPage()
  await keys.goto('http://localhost:4178/')
  await keys.getByText('계정 없이 먼저 둘러보기').click()
  await keys.getByRole('button', { name: '추가' }).click()
  await keys.getByRole('menuitem', { name: '새 폴더' }).click()
  const below = () => keys.locator('dialog').evaluate((d) => document.documentElement.clientHeight - d.getBoundingClientRect().bottom)
  await keys.evaluate(() => ((window.kb = 320), window.visualViewport.dispatchEvent(new Event('resize'))))
  await keys.waitForTimeout(700)
  assert.ok((await below()) >= 320, `창이 키보드에 가림: ${await below()}`)
  assert.match(await keys.locator('.drive > header').evaluate((e) => getComputedStyle(e).filter), /blur/)
  await keys.evaluate(() => ((window.kb = 0), window.visualViewport.dispatchEvent(new Event('resize'))))
  await keys.waitForTimeout(700)
  assert.ok((await below()) < 320)
  await typing.close()

  // 아이폰: 받은 뒤 공유 창으로 저장
  const phone = await browser.newContext({ ...playwright.devices['iPhone 13'] })
  await phone.addInitScript(() => {
    navigator.canShare = () => true
    navigator.share = async ({ files }) => void (window.shared = files.map((f) => `${f.name} ${f.type}`))
  })
  const mobile = await phone.newPage()
  mobile.on('pageerror', (e) => errors.push(e.message))
  await mobile.goto('http://localhost:4178/')
  await mobile.getByText('계정 없이 먼저 둘러보기').click()
  await mobile.locator('.shelf').waitFor()
  assert.equal(await mobile.evaluate(() => scrollY), 0)
  await mobile.getByLabel('백업_노트북.zip 선택').dispatchEvent('click')
  await mobile.getByLabel('플레이리스트_드라이브.mp3 선택').dispatchEvent('click')
  await act(mobile, '다운로드')
  await mobile.locator('.activity', { hasText: '저장' }).click() // 다 받으면 작업 상자에 ‘저장’
  await mobile.locator('.transfers').getByRole('button', { name: '저장' }).waitFor()
  await mobile.waitForTimeout(500)
  if (shots) await mobile.screenshot({ path: `${shots}/share.png` })
  await mobile.locator('.transfers').getByRole('button', { name: '저장' }).click()
  await mobile.locator('.transfers').waitFor({ state: 'hidden' })
  assert.deepEqual((await mobile.evaluate(() => window.shared)).sort(), ['백업_노트북.zip application/zip', '플레이리스트_드라이브.mp3 audio/mpeg'])
  await mobile.waitForTimeout(600)
  if (shots) await mobile.screenshot({ path: `${shots}/actions.png` })
  // 선택 막대는 + 버튼과 같은 높이에 겹치지 않게 놓임
  const [barBox, addBox] = await Promise.all(['.actions', '.add'].map((s) => mobile.locator(s).boundingBox()))
  assert.ok(Math.abs(barBox.y - addBox.y) < 1 && Math.abs(barBox.height - addBox.height) < 1)
  assert.ok(barBox.x + barBox.width <= addBox.x)
  await mobile.locator('.actions').getByRole('button', { name: '폴더로 이동' }).click()
  await mobile.waitForTimeout(500)
  if (shots) await mobile.screenshot({ path: `${shots}/move.png` })
  await mobile.locator('.folder-list').getByRole('button', { name: '사진' }).click()
  await mobile.locator('.folder-list').getByRole('button', { name: '여행' }).click()
  await mobile.waitForTimeout(400)
  if (shots) await mobile.screenshot({ path: `${shots}/picker.png` })
  await mobile.getByRole('button', { name: '여기로 이동' }).click()
  await mobile.getByText('‘사진/여행’ 폴더로 옮겼습니다').waitFor()

  assert.deepEqual(errors, [])
  console.log('e2e 통과')
} finally {
  await browser.close()
  await server.close()
}
