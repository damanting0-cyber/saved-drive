// 텔레그램 오류 코드를 사용자가 할 일이 보이는 문장으로 바꿉니다.
const MESSAGES: [RegExp, string][] = [
  [/^PHONE_NUMBER_INVALID/, '전화번호를 확인해 주세요. +82 10 1234 5678 형식입니다.'],
  [/^PHONE_CODE_INVALID/, '인증 코드가 맞지 않습니다.'],
  [/^PHONE_CODE_EXPIRED/, '인증 코드가 만료됐습니다. 코드를 다시 받아 주세요.'],
  [/^PASSWORD_HASH_INVALID/, '2단계 인증 비밀번호가 맞지 않습니다.'],
  [/^API_ID_INVALID/, 'api_id 또는 api_hash가 맞지 않습니다.'],
  [/^FLOOD_WAIT/, '요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요.'],
]

export function explain(e: unknown): string {
  const code = (e as { text?: unknown })?.text
  const known = typeof code === 'string' && MESSAGES.find(([pattern]) => pattern.test(code))
  if (known) return known[1]
  return e instanceof Error ? e.message : String(e)
}
