import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

// 오프라인에서도 열리도록 앱 파일 목록을 담은 서비스 워커를 만듭니다.
// 글꼴은 조각이 많아 미리 받지 않고, 처음 쓸 때 저장합니다.
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      // PDF 도구는 커서 PDF를 처음 열 때 받습니다.
      const assets = Object.keys(bundle).filter((f) => !f.endsWith('.woff2') && !/pdf/i.test(f) && f !== 'index.html')
      const files = ['./index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', ...assets.map((f) => `./${f}`)]
      const html = bundle['index.html']
      const template = readFileSync('src/sw.template.js', 'utf8')
      const version = createHash('sha256')
        .update(template + files.join() + (html && 'source' in html ? String(html.source) : ''))
        .digest('hex')
        .slice(0, 12)
      const source = template.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}

// PDF를 그릴 때 필요한 보조 파일(한글 글자표, 그림 해석기)을 함께 배포합니다.
function pdfAssets(): Plugin {
  const root = 'node_modules/pdfjs-dist'
  return {
    name: 'pdf-assets',
    apply: 'build',
    generateBundle() {
      for (const [dir, keep] of [['cmaps', /Korea|^KSC|^UniKS/], ['wasm', /\.(wasm|js)$/]] as const) {
        for (const name of readdirSync(`${root}/${dir}`).filter((n) => keep.test(n))) {
          this.emitFile({ type: 'asset', fileName: `pdf/${dir}/${name}`, source: readFileSync(`${root}/${dir}/${name}`) })
        }
      }
    },
  }
}

// 배포본에만 CSP를 넣습니다(개발 서버는 인라인 스크립트가 필요).
const csp = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "connect-src 'self' wss://*.web.telegram.org",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

export default defineConfig({
  base: './',
  optimizeDeps: { exclude: ['@mtcute/wasm'] },
  plugins: [
    serviceWorker(),
    pdfAssets(),
    {
      name: 'csp',
      apply: 'build',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
      ],
    },
  ],
})
