// 텔레그램 오류 코드를 사용자가 할 일이 보이는 문장으로 바꿉니다.
const MESSAGES: [RegExp, string][] = [
  [/^PHONE_NUMBER_INVALID/, '전화번호를 확인해 주세요. 010 1234 5678 또는 +82 10 1234 5678 형식입니다.'],
  [/^PHONE_CODE_INVALID/, '인증 코드가 맞지 않습니다.'],
  [/^PHONE_CODE_EXPIRED/, '인증 코드가 만료됐습니다. 코드를 다시 받아 주세요.'],
  [/^PASSWORD_HASH_INVALID/, '2단계 인증 비밀번호가 맞지 않습니다.'],
  [/^API_ID_INVALID/, 'api_id 또는 api_hash가 맞지 않습니다.'],
  [/^(PHONE_NUMBER_FLOOD|PHONE_PASSWORD_FLOOD)/, '로그인 시도가 너무 많았습니다. 하루쯤 뒤에 다시 시도해 주세요.'],
  [/^PHONE_NUMBER_BANNED/, '텔레그램에서 차단된 번호입니다.'],
  [/^PHONE_NUMBER_UNOCCUPIED/, '텔레그램에 가입되지 않은 번호입니다.'],
  [/^(AUTH_KEY_UNREGISTERED|SESSION_REVOKED|SESSION_EXPIRED)/, '로그인이 끊겼습니다. 앱을 새로 열어 다시 로그인해 주세요.'],
  [/^MESSAGE_ID_INVALID/, '텔레그램에서 이미 지워진 메시지입니다.'],
]

/** 초를 ‘1분 20초’처럼 */
export const left = (s: number) =>
  s < 60 ? `${s}초` : s < 3600 ? `${Math.floor(s / 60)}분 ${s % 60}초` : `${Math.floor(s / 3600)}시간 ${Math.ceil((s % 3600) / 60)}분`

/** 요청 제한이면 다시 할 수 있는 시각. 같은 오류는 늘 같은 시각입니다. */
function deadline(e: unknown): number | null {
  const error = e as { text?: unknown; seconds?: unknown; until?: number }
  if (typeof error?.text !== 'string' || !error.text.startsWith('FLOOD_WAIT') || !Number(error.seconds)) return null
  return (error.until ??= Date.now() + Number(error.seconds) * 1000)
}

/** 자동으로 다시 시도하기까지 기다릴 시간(ms). 요청 제한이면 그 시간이 지난 뒤입니다. */
export function retryDelay(e: unknown): number {
  const until = deadline(e)
  return Math.max(60_000, until ? until - Date.now() + 1000 : 0)
}

export function explain(e: unknown): string {
  const code = (e as { text?: unknown })?.text
  if (typeof code === 'string' && code.startsWith('FLOOD_WAIT')) {
    const until = deadline(e)
    const seconds = until ? Math.ceil((until - Date.now()) / 1000) : 0
    if (until && seconds <= 0) return '이제 다시 시도할 수 있습니다.'
    return `요청이 너무 잦습니다. ${until ? left(seconds) : '잠시'} 뒤에 다시 시도해 주세요.`
  }
  const known = typeof code === 'string' && MESSAGES.find(([pattern]) => pattern.test(code))
  if (known) return known[1]
  return e instanceof Error ? e.message : String(e)
}

/**
 * 오류를 적고, 요청 제한이면 남은 시간을 1초마다 바꿔 씁니다.
 * 그사이 다른 글이 적히거나 요소가 사라지면 멈춥니다. 시간이 다 되면 done을 부릅니다.
 */
export function showError(el: Element, e: unknown, wrap = (text: string) => text, done?: () => void) {
  let shown = (el.textContent = wrap(explain(e)))
  const until = deadline(e)
  if (!until) return
  const timer = setInterval(() => {
    if (!el.isConnected || el.textContent !== shown) return clearInterval(timer)
    shown = el.textContent = wrap(explain(e))
    if (Date.now() < until) return
    clearInterval(timer)
    done?.()
  }, 1000)
}
