import { left } from './errors.ts'

const WINDOW = 8000 // 최근 8초의 속도로 봅니다.

/**
 * 진행한 양을 알려 주면 현재 속도(1초당)와 남은 시간을 돌려줍니다.
 * 아직 알 수 없으면(1초가 안 됐거나 멈춰 있으면) null
 */
export function createMeter(now = () => Date.now()) {
  const samples = [{ at: now(), done: 0 }]
  return (done: number, total: number) => {
    const at = now()
    samples.push({ at, done })
    while (samples.length > 2 && at - samples[1].at >= WINDOW) samples.shift()
    const first = samples[0]
    const seconds = (at - first.at) / 1000
    if (seconds < 1 || done <= first.done) return null
    const rate = (done - first.done) / seconds
    return { rate, remaining: left(Math.max(1, Math.ceil((total - done) / rate))) }
  }
}
