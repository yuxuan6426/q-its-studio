import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { build } from 'vite'

// The exported file works without the application, server, cloud or
// credentials. Keep the public device graph for path checks, omit all
// example counts and batch dates. The viewer never submits a circuit.
export async function pocketTemplate() {
  const blob = await build({
    configFile: false,
    envFile: false,
    publicDir: false,
    mode: 'production',
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    plugins: [
      {
        name: 'pocket-topology',
        enforce: 'pre',
        load(id) {
          if (id.replaceAll(String.fromCharCode(92), '/').endsWith('/src/content/bench.json')) {
            const { device } = JSON.parse(readFileSync(resolve('src/content/bench.json'), 'utf8'))
            return JSON.stringify({ device, batches: [], failed: [] })
          }
        },
      },
    ],
    build: {
      write: false,
      copyPublicDir: false,
      target: 'es2022',
      sourcemap: false,
      lib: { entry: resolve('src/pocket/main.tsx'), name: 'QitsPocket', formats: ['iife'] },
    },
  })
  const outputs = (Array.isArray(blob) ? blob : [blob]).flatMap((v) => ('output' in v ? v.output : []))
  const first = outputs[0]
  if (
    outputs.length !== 1 ||
    first.type !== 'chunk' ||
    first.imports.length ||
    first.dynamicImports.length
  )
    throw Error('Expected a self-contained viewer.')
  const code = first.code.replaceAll('\r\n', '\n')
  const style = readFileSync('src/pocket/page.css', 'utf8').replaceAll('\r\n', '\n')
  if (/<\/script/i.test(code) || /<\/style/i.test(style) || code.includes('__QITS_DATA_GOES_HERE__'))
    throw Error('Invalid standalone content')
  const hash = createHash('sha256').update(code).digest('base64')
  const escape = (v: string) => v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const terms = ['NOTICE', 'LICENSE', 'third_party/LICENSES.txt']
    .map((name) => readFileSync(name, 'utf8').replaceAll('\r\n', '\n').trimEnd())
    .join('\n\n')
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; object-src 'none'">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Q-ITS · 随身实验</title>
<style>${style}</style>
</head>
<body>
<div id="app"><p>正在打开量子实验。请使用支持 JavaScript 的现代浏览器打开此文件。</p></div>
<footer><details><summary>Q-ITS · 使用许可与第三方声明</summary><pre>${escape(terms)}</pre></details></footer>
<script type="application/json" id="qits-data">__QITS_DATA_GOES_HERE__</script>
<script>${code}</script>
</body>
</html>`
}
