// 로그인해 둔 상태면 연결을 기다리지 않고 저장해 둔 목록부터 보여줍니다.
// 실제 작업은 텔레그램에 연결된 뒤에 이어서 합니다.
import type { Account, Drive } from './drive.ts'

export function warmDrive(account: Account, connect: () => Promise<Drive>): Drive {
  let connection: Promise<Drive> | null = null
  const real = () =>
    (connection ??= connect().catch((e) => {
      connection = null // 다음 작업 때 다시 연결합니다.
      throw e
    }))
  real().catch(() => {})
  return {
    account,
    list: async (...args) => (await real()).list(...args),
    thumbnail: async (...args) => (await real()).thumbnail(...args),
    head: async (...args) => (await real()).head(...args),
    range: async (...args) => (await real()).range!(...args),
    preview: async (...args) => (await real()).preview!(...args),
    attachPreview: async (...args) => (await real()).attachPreview!(...args),
    createFolder: async (...args) => (await real()).createFolder(...args),
    upload: async (...args) => (await real()).upload(...args),
    download: async (...args) => (await real()).download(...args),
    update: async (...args) => (await real()).update(...args),
    remove: async (...args) => (await real()).remove(...args),
    logOut: async () => (await real()).logOut(),
  }
}
