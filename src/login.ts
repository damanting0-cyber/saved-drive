import { SentCode, type TelegramClient } from '@mtcute/web'
import qrcode from 'qrcode-generator'
import { ask, h } from './dom.ts'
import { normalizePhone, type Drive } from './drive.ts'
import { explain } from './errors.ts'
import { clearOfflineData, loadSnapshot, offlineDrive } from './offline.ts'
import { createClient, isRpc, openDrive, resume, type ApiKeys } from './telegram.ts'

const KEYS = 'saved-drive-api'
const PENDING = 'saved-drive-code'
const PENDING_FOR = 5 * 60_000

type Sent = Pick<SentCode, 'type' | 'phoneCodeHash'>

// 코드를 보러 텔레그램 앱에 다녀오는 사이 화면이 새로 열려도, 코드를 다시 요청하지 않게 합니다.
function savePending(phone: string, sent: Sent) {
  const { type, phoneCodeHash } = sent
  localStorage.setItem(PENDING, JSON.stringify({ phone, type, phoneCodeHash, at: Date.now() }))
}

function takePending(): ({ phone: string } & Sent) | null {
  try {
    const value = JSON.parse(localStorage.getItem(PENDING) ?? 'null')
    if (value && Date.now() - value.at < PENDING_FOR) return value
  } catch {
    // 깨진 값은 버립니다.
  }
  localStorage.removeItem(PENDING)
  return null
}

function builtinKeys(): ApiKeys | null {
  const apiId = Number(import.meta.env.VITE_TG_API_ID)
  const apiHash = import.meta.env.VITE_TG_API_HASH
  return apiId && apiHash ? { apiId, apiHash } : null
}

function savedKeys(): ApiKeys | null {
  try {
    const keys = JSON.parse(localStorage.getItem(KEYS) ?? 'null')
    return keys?.apiId && keys?.apiHash ? keys : null
  } catch {
    return null
  }
}

/** 로그인해 둔 계정에 다시 연결합니다. 로그인이 끊겼으면 null */
export async function reconnect(): Promise<Drive | null> {
  const keys = builtinKeys() ?? savedKeys()
  return keys ? resume(createClient(keys)) : null
}

export function showLogin(root: HTMLElement, open: (drive: Drive) => void, demo: () => void) {
  const done = (drive: Drive) => {
    localStorage.removeItem(PENDING)
    open(drive)
  }
  const panel = h('section', { className: 'panel' })
  const error = h('p', { className: 'error', role: 'alert' })
  let client: TelegramClient | null = null
  const qrAbort = { current: null as AbortController | null }

  root.replaceChildren(
    h(
      'main',
      { className: 'login' },
      h(
        'div',
        { className: 'intro' },
        h('h1', {}, '저장함'),
        h('p', {}, '텔레그램 ‘저장된 메시지’를 폴더가 있는 내 드라이브로 씁니다.'),
        h(
          'ul',
          {},
          h('li', {}, '끌어다 놓아 원본 그대로 업로드'),
          h('li', {}, '폴더, 검색, 종류별 보기, 한꺼번에 정리'),
          h('li', {}, '브라우저가 텔레그램에 직접 연결하며 중간 서버가 없습니다'),
        ),
      ),
      panel,
    ),
  )

  const show = (...nodes: (Node | null)[]) => {
    qrAbort.current?.abort()
    error.textContent = ''
    panel.replaceChildren(...nodes.filter((n): n is Node => n !== null), error)
    panel.querySelector('input')?.focus()
  }

  // 제출 중에는 버튼을 잠그고, 실패하면 이유를 보여줍니다.
  const form = (submit: () => Promise<void>, ...nodes: (Node | null)[]) => {
    const el = h('form', {}, ...nodes)
    el.onsubmit = async (event) => {
      event.preventDefault()
      const buttons = el.querySelectorAll('button')
      buttons.forEach((b) => (b.disabled = true))
      error.textContent = ''
      try {
        await submit()
      } catch (e) {
        error.textContent = explain(e)
      } finally {
        buttons.forEach((b) => (b.disabled = false))
      }
    }
    return el
  }

  const field = (label: string, props: Partial<HTMLInputElement> & Record<string, unknown>) => {
    const input = h('input', { required: true, ...props })
    return { input, el: h('label', {}, label, input) }
  }

  const demoButton = () => h('button', { type: 'button', className: 'link', onclick: demo }, '계정 없이 먼저 둘러보기')

  function keysStep() {
    const id = field('api_id', { inputMode: 'numeric', pattern: '\\s*\\d+\\s*', value: String(savedKeys()?.apiId ?? '') })
    const hash = field('api_hash', { value: savedKeys()?.apiHash ?? '', autocomplete: 'off' })
    show(
      h('h2', {}, '처음 한 번만 준비'),
      h(
        'p',
        {},
        h('a', { href: 'https://my.telegram.org/apps', target: '_blank', rel: 'noreferrer' }, 'my.telegram.org'),
        ' 에 로그인해 API development tools에서 값을 만든 뒤 붙여 넣으세요. 이 브라우저에만 저장됩니다.',
      ),
      form(
        async () => {
          const keys = { apiId: Number(id.input.value), apiHash: hash.input.value.trim() }
          localStorage.setItem(KEYS, JSON.stringify(keys))
          await connect(keys)
        },
        id.el,
        hash.el,
        h('button', { className: 'primary' }, '다음'),
      ),
      demoButton(),
    )
  }

  async function connect(keys: ApiKeys) {
    await client?.destroy()
    client = createClient(keys)
    error.textContent = ''
    const waiting = h('p', { role: 'status' }, '텔레그램에 연결하는 중…')
    panel.append(waiting)
    let timer = 0
    let drive: Drive | null
    try {
      // 연결이 막힌 네트워크에서는 라이브러리가 계속 재시도하므로 제한 시간을 둡니다.
      drive = await Promise.race([
        resume(client),
        new Promise<never>((_, reject) => {
          timer = window.setTimeout(
            () => reject(new Error('텔레그램에 연결하지 못했습니다. 인터넷 연결이나 방화벽을 확인해 주세요.')),
            20_000,
          )
        }),
      ])
    } finally {
      clearTimeout(timer)
      waiting.remove()
    }
    if (drive) return done(drive)
    // 로그인이 끊긴 계정의 목록은 남기지 않습니다.
    await clearOfflineData()
    const pending = takePending()
    if (pending) codeStep(pending.phone, pending)
    else phoneStep()
  }

  function phoneStep() {
    const phone = field('전화번호', { type: 'tel', placeholder: '010 1234 5678', autocomplete: 'tel' })
    show(
      h('h2', {}, '텔레그램 계정 연결'),
      form(
        async () => {
          const number = normalizePhone(phone.input.value)
          const sent = await client!.sendCode({ phone: number })
          if (sent instanceof SentCode) {
            savePending(number, sent)
            codeStep(number, sent)
          } else done(await openDrive(client!))
        },
        phone.el,
        h('button', { className: 'primary' }, '인증 코드 받기'),
      ),
      h('button', { type: 'button', onclick: qrStep }, 'QR 코드로 연결'),
      builtinKeys() ? null : h('button', { type: 'button', className: 'link', onclick: keysStep }, 'api_id 바꾸기'),
      demoButton(),
    )
  }

  function codeStep(phone: string, sent: Sent) {
    const code = field('인증 코드', { inputMode: 'numeric', autocomplete: 'one-time-code' })
    show(
      h('h2', {}, '코드 입력'),
      h('p', {}, sent.type === 'app' ? '텔레그램 앱으로 보낸 코드를 입력하세요.' : `${phone} 로 보낸 코드를 입력하세요.`),
      form(
        async () => {
          try {
            await client!.signIn({ phone, phoneCodeHash: sent.phoneCodeHash, phoneCode: code.input.value.trim() })
          } catch (e) {
            if (isRpc(e, 'SESSION_PASSWORD_NEEDED')) return passwordStep()
            throw e
          }
          done(await openDrive(client!))
        },
        code.el,
        h('button', { className: 'primary' }, '연결'),
      ),
      h('button', { type: 'button', className: 'link', onclick: () => (localStorage.removeItem(PENDING), phoneStep()) }, '번호 다시 입력'),
    )
  }

  function passwordStep() {
    const password = field('2단계 인증 비밀번호', { type: 'password', autocomplete: 'current-password' })
    show(
      h('h2', {}, '비밀번호 확인'),
      form(
        async () => {
          await client!.checkPassword(password.input.value)
          done(await openDrive(client!))
        },
        password.el,
        h('button', { className: 'primary' }, '연결'),
      ),
    )
  }

  async function qrStep() {
    const holder = h('div', { className: 'qr' }, '코드를 만드는 중…')
    show(
      h('h2', {}, 'QR 코드로 연결'),
      h('p', {}, '휴대폰 텔레그램에서 설정 → 기기 → 데스크톱 기기 연결을 누르고 비춰 주세요.'),
      holder,
      h('button', { type: 'button', className: 'link', onclick: phoneStep }, '전화번호로 연결'),
    )
    const abort = (qrAbort.current = new AbortController())
    try {
      await client!.signInQr({
        abortSignal: abort.signal,
        onUrlUpdated: (url) => {
          const qr = qrcode(0, 'M')
          qr.addData(url)
          qr.make()
          holder.replaceChildren(h('img', { src: qr.createDataURL(6, 12), alt: '텔레그램 로그인 QR 코드' }))
        },
        password: async () => {
          const value = await ask({ title: '2단계 인증 비밀번호', input: 'password', ok: '연결' })
          if (value === null) {
            abort.abort()
            throw new Error('연결을 취소했습니다.')
          }
          return value
        },
        invalidPasswordCallback: () => {
          error.textContent = '2단계 인증 비밀번호가 맞지 않습니다.'
        },
      })
      done(await openDrive(client!))
    } catch (e) {
      if (!abort.signal.aborted) error.textContent = explain(e)
    }
  }

  const snapshotButton = async () => {
    const snapshot = await loadSnapshot()
    if (!snapshot) return null
    return h('button', { type: 'button', onclick: () => done(offlineDrive(snapshot)) }, '저장된 목록 보기')
  }

  async function start(keys: ApiKeys) {
    // 연결이 느려도 기다리지 않고 볼 수 있게 합니다.
    show(await snapshotButton(), demoButton())
    try {
      await connect(keys)
    } catch (e) {
      show(
        h('h2', {}, '연결하지 못했습니다'),
        h('button', { type: 'button', className: 'primary', onclick: () => start(keys) }, '다시 연결'),
        await snapshotButton(),
        builtinKeys() ? null : h('button', { type: 'button', className: 'link', onclick: keysStep }, 'api_id 바꾸기'),
        demoButton(),
      )
      error.textContent = explain(e)
    }
  }

  const keys = builtinKeys() ?? savedKeys()
  if (keys) start(keys)
  else keysStep()
}
