// 텔레그램은 '파일'로 올린 영상의 썸네일을 잘 만들어 주지 않아 직접 한 장면을 뽑습니다.

/** 거의 새까만 그림인지 */
export async function isDark(blob: Blob): Promise<boolean> {
  if (typeof document === 'undefined') return false
  const image = await createImageBitmap(blob).catch(() => null)
  if (!image) return false
  const canvas = draw(image, image.width, image.height, 16)
  image.close()
  return darkCanvas(canvas)
}

/** 사진 원본으로 목록용 작은 그림을 만듭니다. 이 기기가 못 읽는 형식이면 null */
export async function shrink(blob: Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = draw(image, image.naturalWidth, image.naturalHeight, 320)
    return await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.8))
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

function draw(source: CanvasImageSource, width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

function darkCanvas(canvas: HTMLCanvasElement) {
  const small = draw(canvas, canvas.width, canvas.height, 16)
  const data = small.getContext('2d')!.getImageData(0, 0, small.width, small.height).data
  for (let i = 0; i < data.length; i += 4) if (Math.max(data[i], data[i + 1], data[i + 2]) > 40) return false
  return true
}

/**
 * 영상의 한 장면. 뽑을 수 없으면 null.
 * 주소(./stream/번호)를 주면 필요한 부분만 받아서, 파일 끝에 정보가 있는 영상도 열립니다.
 */
export function videoFrame(source: Blob | string): Promise<Blob | null> {
  if (typeof document === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    const video = document.createElement('video')
    const url = typeof source === 'string' ? source : URL.createObjectURL(source)
    let settled = false
    let last: HTMLCanvasElement | null = null // 모두 어두우면 마지막 장면을 씁니다.
    let times = [0.1]
    const done = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      video.removeAttribute('src')
      video.load()
      video.remove()
      if (typeof source !== 'string') URL.revokeObjectURL(url)
      if (last) last.toBlob(resolve, 'image/jpeg', 0.8)
      else resolve(null)
    }
    const grab = () => {
      if (video.videoWidth) last = draw(video, video.videoWidth, video.videoHeight, 320)
    }
    // 첫 장면은 검은 화면인 경우가 많아 조금 뒤부터 보고, 어두우면 더 뒤를 봅니다.
    const next = () => {
      const time = times.shift()
      if (time === undefined) return done()
      video.currentTime = time
    }
    const timer = setTimeout(() => {
      if (!last && video.readyState >= 2) grab()
      done()
    }, typeof source === 'string' ? 30000 : 6000)
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.onloadedmetadata = () => {
      const d = video.duration
      if (Number.isFinite(d)) times = [Math.min(1, d / 10), d * 0.25, d * 0.5]
      next()
    }
    video.onseeked = async () => {
      // 아이폰은 한 번 재생해야 화면이 그려집니다. 그려질 때까지 잠깐 기다립니다.
      await video.play().then(
        () => new Promise<void>((r) => {
          const limit = setTimeout(r, 500)
          video.requestVideoFrameCallback?.(() => (clearTimeout(limit), r()))
        }),
        () => {},
      )
      if (settled) return
      video.pause()
      grab()
      if (last && !darkCanvas(last)) done()
      else next()
    }
    video.onerror = done
    // 화면 밖에 두어야 아이폰이 장면을 읽어 옵니다.
    video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none'
    document.body.append(video)
    video.src = url
    video.load()
  })
}
