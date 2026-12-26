import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './style.css'
import type { Drive } from './drive.ts'
import { followKeyboard } from './keyboard.ts'
import { loadSnapshot, offlineDrive } from './offline.ts'
import { applySettings, loadSettings } from './settings.ts'
import { takeResume, watchForUpdates } from './update.ts'
import { showDrive } from './view.ts'

const root = document.querySelector<HTMLElement>('#app')!
let opened = false
let demo = false
let folder = ''
const resumed = takeResume()

applySettings(loadSettings())
followKeyboard()

function open(drive: Drive, isDemo = false) {
  if (opened) return
  opened = true
  demo = isDemo
  folder = resumed?.folder ?? ''
  showDrive(root, drive, isDemo, folder, (next) => (folder = next))
}

async function openDemo() {
  const { createDemoDrive } = await import('./demo.ts')
  open(createDemoDrive(), true)
}

// 새 버전이 배포되면 옛 조각 파일이 서버에서 사라집니다. 그때는 새 화면을 받습니다.
window.addEventListener('vite:preloadError', () => {
  const last = Number(sessionStorage.getItem('saved-drive-reloaded'))
  if (!navigator.onLine || Date.now() - last < 15_000) return
  sessionStorage.setItem('saved-drive-reloaded', String(Date.now()))
  location.reload()
})

if (import.meta.env.PROD) watchForUpdates(() => ({ folder, demo }))

async function start() {
  if (resumed?.demo) return openDemo()

  // 인터넷이 없고 저장해 둔 목록이 있으면 바로 보여줍니다.
  const snapshot = navigator.onLine ? undefined : await loadSnapshot()
  if (snapshot) return open(offlineDrive(snapshot))

  // 텔레그램 라이브러리는 용량이 커서 화면이 뜬 뒤에 불러옵니다.
  const { showLogin } = await import('./login.ts')
  showLogin(root, open, openDemo)
}

start()
