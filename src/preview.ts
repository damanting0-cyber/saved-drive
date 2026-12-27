// 올릴 때 함께 올려 두는 가벼운 미리보기. 사진은 작게 줄인 것, 영상은 앞 10초를 낮은 화질로 담은 것.

export const PREVIEW_PHOTO_OVER = 700 * 1024 // 이보다 작은 사진은 원본을 바로 봐도 빠릅니다.
export const PREVIEW_VIDEO_OVER = 20 * 1024 * 1024
const PHOTO_SIDE = 1280
const VIDEO_SIDE = 480
const CLIP_SECONDS = 10

/** 만들 필요가 없거나 이 기기에서 만들 수 없으면 null. 올리기는 그대로 진행합니다. */
export async function makePreview(
  file: File,
  signal: AbortSignal,
  onProgress: (done: number, total: number) => void,
): Promise<File | null> {
  if (typeof document === 'undefined') return null
  if (/^image\/(?!gif|svg)/.test(file.type) && file.size > PREVIEW_PHOTO_OVER) {
    onProgress(0, 1)
    return photo(file).catch(() => null)
  }
  if (file.type.startsWith('video/') && file.size > PREVIEW_VIDEO_OVER) {
    onProgress(0, 1)
    return clip(file, signal, onProgress).catch(() => null)
  }
  return null
}

function canvasFor(width: number, height: number, side: number) {
  const scale = Math.min(1, side / Math.max(width, height))
  const canvas = document.createElement('canvas')
  // 영상 압축은 짝수 크기만 받는 기기가 있습니다.
  canvas.width = Math.max(2, Math.round((width * scale) / 2) * 2)
  canvas.height = Math.max(2, Math.round((height * scale) / 2) * 2)
  return canvas
}

async function photo(file: File): Promise<File | null> {
  const image = await createImageBitmap(file)
  const canvas = canvasFor(image.width, image.height, PHOTO_SIDE)
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.72))
  return blob && blob.size < file.size ? new File([blob], 'preview.jpg', { type: 'image/jpeg' }) : null
}

/** 화면에 재생하며 녹화하므로 영상 길이만큼(최대 10초) 걸립니다. 소리는 담지 않습니다. */
function clip(file: File, signal: AbortSignal, onProgress: (done: number, total: number) => void): Promise<File | null> {
  const type = ['video/mp4', 'video/webm'].find((t) => window.MediaRecorder?.isTypeSupported(t))
  if (!type || !HTMLCanvasElement.prototype.captureStream) return Promise.resolve(null)
  return new Promise((resolve) => {
    const video = document.createElement('video')
    const url = URL.createObjectURL(file)
    let recorder: MediaRecorder | null = null
    let frame = 0
    let settled = false
    const parts: Blob[] = []
    const done = (result: File | null) => {
      if (settled) return
      settled = true
      clearTimeout(limit)
      clearInterval(frame)
      signal.removeEventListener('abort', stop)
      if (recorder?.state === 'recording') recorder.stop()
      video.pause()
      video.removeAttribute('src')
      video.load()
      video.remove()
      URL.revokeObjectURL(url)
      resolve(result)
    }
    const stop = () => done(null)
    const limit = setTimeout(stop, (CLIP_SECONDS + 15) * 1000)
    signal.addEventListener('abort', stop)
    video.muted = true
    video.playsInline = true
    video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none'
    document.body.append(video)
    video.onerror = stop
    video.onloadeddata = async () => {
      video.onloadeddata = null
      const canvas = canvasFor(video.videoWidth, video.videoHeight, VIDEO_SIDE)
      const g = canvas.getContext('2d')!
      const length = Math.min(CLIP_SECONDS, Number.isFinite(video.duration) ? video.duration : CLIP_SECONDS)
      try {
        await video.play()
        recorder = new MediaRecorder(canvas.captureStream(24), { mimeType: type, videoBitsPerSecond: 600_000 })
        recorder.ondataavailable = (e) => parts.push(e.data)
        recorder.onstop = () => {
          const blob = new Blob(parts, { type })
          done(blob.size ? new File([blob], `preview.${type.slice(6)}`, { type }) : null)
        }
        recorder.start()
      } catch {
        return stop()
      }
      frame = window.setInterval(() => {
        g.drawImage(video, 0, 0, canvas.width, canvas.height)
        onProgress(Math.min(video.currentTime, length), length)
        if (video.currentTime >= length || video.ended) {
          clearInterval(frame)
          // onstop 에서 마무리합니다.
          if (recorder!.state === 'recording') recorder!.stop()
        }
      }, 1000 / 24)
    }
    video.src = url
    video.load()
  })
}
