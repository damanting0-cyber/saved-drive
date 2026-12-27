import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './style.css'
import type { Drive, DriveItem } from './drive.ts'
import { followKeyboard } from './keyboard.ts'
import { clearOfflineData, loadSnapshot, offlineDrive } from './offline.ts'
import { applySettings, loadSettings } from './settings.ts'
import { takeResume, watchForUpdates } from './update.ts'
import { showDrive } from './view.ts'
import { warmDrive } from './warm.ts'

const root = document.querySelector<HTMLElement>('#app')!
let opened = false
let demo = false
let folder = ''
const resumed = takeResume()
const LAST_FOLDER = 'saved-drive-last-folder' // 앱을 다시 열어도 보던 폴더로

applySettings(loadSettings())
followKeyboard()

function open(drive: Drive, isDemo = false, cached: DriveItem[] = []) {
  if (opened) return
  opened = true
  demo = isDemo
  folder = resumed?.folder ?? (isDemo ? '' : (localStorage.getItem(LAST_FOLDER) ?? ''))
  showDrive(root, drive, isDemo, folder, (next) => {
    folder = next
    if (!isDemo) localStorage.setItem(LAST_FOLDER, next)
  }, cached)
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

  // 저장해 둔 목록이 있으면(로그인해 둔 상태) 로그인 화면 없이 바로 보여줍니다.
  const snapshot = await loadSnapshot()
  if (snapshot && !navigator.onLine) return open(offlineDrive(snapshot))
  if (snapshot) {
    const connect = async () => {
      const { reconnect } = await import('./login.ts')
      const drive = await reconnect()
      if (drive) return drive
      // 다른 기기에서 로그아웃시킨 경우: 저장본을 지우고 로그인 화면으로 갑니다.
      await clearOfflineData()
      location.reload()
      return new Promise<never>(() => {})
    }
    return open(warmDrive(snapshot.account, connect), false, snapshot.items)
  }

  // 텔레그램 라이브러리는 용량이 커서 화면이 뜬 뒤에 불러옵니다.
  const { showLogin } = await import('./login.ts')
  showLogin(root, open, openDemo)
}

start()

// 화면 확대를 막습니다. 사파리는 viewport 설정만으로는 두 손가락 확대가 됩니다.
document.addEventListener('gesturestart', (e) => e.preventDefault())
