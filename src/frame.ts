// 텔레그램은 '파일'로 올린 영상의 썸네일을 잘 만들어 주지 않아 직접 한 장면을 뽑습니다.

/** 영상(또는 앞부분만 받은 영상)의 한 장면. 뽑을 수 없으면 null */
export function videoFrame(blob: Blob): Promise<Blob | null> {
  if (typeof document === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    const video = document.createElement('video')
    const url = URL.createObjectURL(blob)
    let settled = false
    const done = (result: Blob | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
      resolve(result)
    }
    const draw = () => {
      const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight))
      if (!video.videoWidth) return done(null)
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(video.videoWidth * scale)
      canvas.height = Math.round(video.videoHeight * scale)
      canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height)
      canvas.toBlob(done, 'image/jpeg', 0.8)
    }
    // 앞부분만 있으면 원하는 시점까지 못 갈 수 있어, 그때는 첫 장면을 씁니다.
    const timer = setTimeout(() => (video.readyState >= 2 ? draw() : done(null)), 6000)
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.onloadedmetadata = () => {
      // 첫 장면은 검은 화면인 경우가 많아 조금 뒤를 봅니다.
      video.currentTime = Number.isFinite(video.duration) ? Math.min(1, video.duration / 10) : 0.1
    }
    video.onseeked = draw
    video.onerror = () => done(null)
    video.src = url
    video.load()
  })
}
