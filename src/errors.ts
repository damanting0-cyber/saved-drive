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

export function explain(e: unknown): string {
  const code = (e as { text?: unknown })?.text
  if (typeof code === 'string' && code.startsWith('FLOOD_WAIT')) {
    const seconds = Number((e as { seconds?: unknown }).seconds)
    const wait = !seconds ? '잠시' : seconds < 60 ? `${seconds}초` : seconds < 5400 ? `약 ${Math.ceil(seconds / 60)}분` : `약 ${Math.ceil(seconds / 3600)}시간`
    return `요청이 너무 잦습니다. ${wait} 뒤에 다시 시도해 주세요.`
  }
  const known = typeof code === 'string' && MESSAGES.find(([pattern]) => pattern.test(code))
  if (known) return known[1]
  return e instanceof Error ? e.message : String(e)
}
