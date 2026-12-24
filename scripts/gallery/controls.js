const v = document.querySelector('video'),
  cc = document.getElementById('caption'),
  buttons = [...document.querySelectorAll('[data-at]')],
  notes = [
    '第一拍叠加，第六拍让三条轨道联动。',
    '留下一个悬空端，调优并在本地试跑。',
    '逐拍比较两版，确认后才采用改稿。',
    '001 和 110 的末态概率分别为 70% 和 30%。',
  ]
const track = v.addTextTrack('captions', '中文说明', 'zh-CN')
track.mode = 'hidden'
buttons.forEach((b, i) => {
  const time = +b.dataset.at
  track.addCue(new VTTCue(time, buttons[i + 1] ? +buttons[i + 1].dataset.at : 24.167, notes[i]))
  b.onclick = () => {
    v.scrollIntoView({ block: 'nearest' })
    v.currentTime = time
    v.play().catch(() => (cc.textContent = '可直接用本机播放器打开 MP4。'))
  }
})
v.ontimeupdate = () => {
  const k = buttons.findLastIndex((b) => v.currentTime >= +b.dataset.at - 0.001)
  buttons.forEach((b, i) => b.setAttribute('aria-current', String(i === k)))
  cc.textContent = notes[k]
}
// Keep the demonstration and the two exported performances mutually exclusive.
const media = [...document.querySelectorAll('audio,video')]
for (const node of media)
  node.addEventListener('play', () => {
    for (const other of media) if (other !== node && !other.paused) other.pause()
  })
const directions = __PREDICTIONS__
const axes = document.querySelector('#axes')
const wins = new Set()
const text = (selector, content) => {
  document.querySelector(selector).textContent = content
}
const percentage = (n) => (100 * n).toFixed(2) + '%'
function changeBasis() {
  const key = [...axes.querySelectorAll('input:checked')].map((input) => input.value).join('')
  const [a, b] = directions[key]
  text('#basis', key)
  const rows = [...document.querySelectorAll('.chart tbody tr')]
  rows.forEach((row, i) => {
    for (const [column, series] of [a, b].entries()) {
      const td = row.querySelectorAll('td')[column]
      td.querySelector('b').textContent = percentage(series[i])
      td.querySelector('i').style.setProperty('--width', percentage(series[i]))
    }
  })
  const even = (p) => p[0] + p[3] + p[5] + p[6]
  const differs = Math.abs(even(a) - even(b)) > 1e-8
  if (differs) wins.add(key)
  const message = differs
    ? '两版分开了。看 000、011、101 和 110，它们都有偶数个 1。'
    : key === 'ZZZ'
      ? '两版的 001 和 110 都是 7 比 3。试着把一条轨道切到 X。'
      : key.includes('Z')
        ? '两版还是一样。在这个例子中，只要留着一个 Z，正负号就藏在读数里。'
        : '八个读数都占 12.50%。把一条轨道从 Y 切到 X 试试。'
  text('#finding', key + ' · 读到偶数个 1 的概率')
  text('#why', 'A 为 ' + percentage(even(a)) + '，B 为 ' + percentage(even(b)) + '。' + message)
  text('#wins', wins.size === 4 ? '已找全 4 组能区分的方向' : '能区分的方向　' + wins.size + ' / 4')
  text('#found', [...wins].join(' · '))
}
axes.addEventListener('change', changeBasis)
for (const key of ['X', 'Z'])
  document.querySelector('#' + key.toLowerCase().repeat(3)).onclick = () => {
    for (const radio of axes.querySelectorAll('input[value="' + key + '"]')) radio.checked = true
    changeBasis()
  }
changeBasis()
const downloads = __DOWNLOADS__
for (const link of document.querySelectorAll('a[download]')) {
  const file = link.getAttribute('href')
  if (!Object.hasOwn(downloads, file)) continue
  link.addEventListener('click', (event) => {
    event.preventDefault()
    const bytes = Uint8Array.from(atob(downloads[file]), (ch) => ch.charCodeAt(0))
    const type = file.endsWith('.csv') ? 'text/csv;charset=utf-8' : 'application/json'
    const url = URL.createObjectURL(new Blob([bytes], { type }))
    const a = document.createElement('a')
    a.href = url
    a.download = file
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  })
}
