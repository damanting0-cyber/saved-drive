import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './style.css'
import type { Drive } from './drive.ts'
import { loadSnapshot, offlineDrive } from './offline.ts'
import { applySettings, loadSettings } from './settings.ts'
import { showDrive } from './view.ts'

const root = document.querySelector<HTMLElement>('#app')!
let opened = false

applySettings(loadSettings())

function open(drive: Drive, isDemo = false) {
  if (opened) return
  opened = true
  showDrive(root, drive, isDemo)
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
}

async function start() {
  // 인터넷이 없고 저장해 둔 목록이 있으면 바로 보여줍니다.
  const snapshot = navigator.onLine ? undefined : await loadSnapshot()
  if (snapshot) return open(offlineDrive(snapshot))

  // 텔레그램 라이브러리는 용량이 커서 화면이 뜬 뒤에 불러옵니다.
  const { showLogin } = await import('./login.ts')
  showLogin(root, open, async () => {
    const { createDemoDrive } = await import('./demo.ts')
    open(createDemoDrive(), true)
  })
}

start()
