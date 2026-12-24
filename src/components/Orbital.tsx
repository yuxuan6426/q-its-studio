import { useEffect, useRef } from 'react'

// Procedural light trails rendered only on mount. This is a decorative drawing,
// intentionally decoupled from the quantitative plots in the lesson.
function paint(canvas: HTMLCanvasElement) {
  const w = 800,
    h = 260
  const dpr = Math.max(1.5, Math.min(2.5, window.devicePixelRatio))
  canvas.width = w * dpr
  canvas.height = h * dpr
  const c = canvas.getContext('2d')
  if (!c) return
  c.scale(dpr, dpr)
  const tau = Math.PI * 2
  let seed = 382
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  function light(x: number, y: number, r: number, color: string, power: number) {
    const g = c!.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, 'rgba(' + color + ',' + power + ')')
    g.addColorStop(0.18, 'rgba(' + color + ',' + power * 0.56 + ')')
    g.addColorStop(0.5, 'rgba(' + color + ',' + power * 0.15 + ')')
    g.addColorStop(1, 'rgba(' + color + ',0)')
    c!.fillStyle = g
    c!.fillRect(x - r, y - r, r * 2, r * 2)
  }
  function dot(x: number, y: number, r: number, color: string) {
    c!.beginPath()
    c!.arc(x, y, r, 0, tau)
    c!.fillStyle = color
    c!.fill()
  }
  c.globalCompositeOperation = 'lighter'
  const ice = '38,177,255',
    blue = '49,78,252',
    lilac = '132,82,239'
  light(555, 100, 290, blue, 0.56)
  light(370, 190, 180, ice, 0.28)
  light(500, 186, 160, lilac, 0.3)
  for (let i = 0; i < 1200; i++) {
    const x = random() * w,
      y = random() * h,
      lum = random() ** 5
    dot(x, y, 0.17 + lum * 0.68, 'rgba(180,212,255,' + (0.08 + lum * 0.48) + ')')
    if (lum > 0.96) light(x, y, 5, ice, 0.35)
  }
  // Dotted, twisted field lines pass through the orbit.
  for (let j = 0; j < 34; j++) {
    const k = j / 33
    for (let i = 0; i < 300; i++) {
      const x = i * 2.75
      const y =
        134 +
        Math.sin(x * 0.0108 + 4.05 + k * 1.45) * (52 + 20 * k) +
        38 * k +
        14 * Math.cos(0.02 * x - 1.6 * k)
      const amp = 0.18 + 0.22 * Math.pow(Math.sin(x * 0.012 + k * 1.35), 4)
      dot(x, y, 0.42 + 0.33 * k, 'rgba(' + (k < 0.65 ? ice : lilac) + ',' + amp + ')')
    }
  }
  const cx = 474,
    cy = 129
  // Project the two envelopes of a twisted band from 3D.
  for (let j = 0; j <= 56; j++) {
    const s = j / 56
    c.beginPath()
    for (let i = 0; i <= 380; i++) {
      const a = (i / 380) * tau,
        u = s - 0.5
      const r = 131 + 33 * Math.cos(2 * a + u * 3.6)
      const x = cx + r * Math.cos(a)
      const y =
        cy + (0.54 + 0.24 * s) * r * Math.sin(a) - 54 * Math.cos(a) + 28 * Math.sin(2 * a + 2.7 * u)
      if (i === 0) c.moveTo(x, y)
      else c.lineTo(x, y)
    }
    const g = c.createLinearGradient(314, 80, 618, 176)
    g.addColorStop(0, 'rgba(23,169,238,.33)')
    g.addColorStop(0.49, 'rgba(81,124,245,.065)')
    g.addColorStop(1, 'rgba(137,91,231,.5)')
    c.strokeStyle = g
    c.lineWidth = j % 7 === 0 ? 0.83 : 0.41
    c.stroke()
  }
  function ring(
    a: number,
    b: number,
    rotation: number,
    color: string,
    width: number,
    alpha: number,
    mark?: number,
    offset = 0,
  ) {
    c!.save()
    c!.translate(cx + offset, cy)
    c!.rotate(rotation)
    c!.strokeStyle = 'rgba(' + color + ',' + alpha + ')'
    c!.lineWidth = width
    c!.beginPath()
    c!.ellipse(0, 0, a, b, 0, 0, tau)
    c!.stroke()
    if (mark !== undefined) {
      const x = a * Math.cos(mark),
        y = b * Math.sin(mark)
      light(x, y, 34, color, 0.67)
      light(x, y, 14, color, 0.86)
      dot(x, y, 3.6, '#ceefff')
    }
    c!.restore()
  }
  ring(260, 48, -0.32, ice, 0.65, 0.45)
  ring(212, 42, 0.37, lilac, 0.75, 0.52, 3.18)
  ring(190, 56, -0.44, ice, 1, 0.74, 0.52)
  ring(164, 55, -0.63, blue, 1, 0.46)
  ring(146, 79, 0.56, lilac, 0.8, 0.59, 1.1)
  // Projected spherical point lattice, brightest at its tangent.
  c.save()
  c.translate(cx, cy)
  c.rotate(-0.46)
  for (let j = 0; j <= 68; j++) {
    const a = (j / 68 - 0.5) * Math.PI,
      r = 91
    for (let i = 0; i < 138; i++) {
      const b = (tau * i) / 138 + 0.135 * j
      const x = Math.cos(a) * Math.cos(b) * r,
        y = Math.sin(a) * r,
        z = Math.cos(a) * Math.sin(b) * r
      const yy = y * 0.944 + z * 0.33,
        zz = (z * 0.944 - y * 0.33) / r
      const a1 = 0.13 + 0.25 * (0.5 + zz * 0.5) + 0.36 * (1 - Math.abs(zz)) ** 6
      const k = (x / r + 1) / 2
      dot(
        x,
        yy,
        0.34 + 0.48 * a1,
        'rgba(' + Math.round(48 + k * 105) + ',' + Math.round(202 - k * 69) + ',255,' + a1 + ')',
      )
    }
  }
  c.restore()
  ring(91.5, 91.5, 0, ice, 0.72, 0.52)
  ring(92, 29, -0.42, ice, 1.03, 0.9, 3.62)
  ring(92, 38, 1.07, lilac, 0.85, 0.68)
  ring(115, 46, -0.85, ice, 0.56, 0.48)
  light(cx - 69, cy - 57, 82, ice, 0.47)
  light(cx + 78, cy + 39, 83, lilac, 0.5)
  light(cx, cy, 67, blue, 0.65)
  light(cx, cy, 28, ice, 0.74)
  light(cx, cy, 10, '180,225,255', 0.97)
  dot(cx, cy, 4, 'white')
  for (const [x, y] of [
    [253, 69],
    [687, 162],
    [354, 223],
    [531, 40],
    [321, 150],
    [628, 222],
    [715, 49],
  ]) {
    light(x, y, 12, ice, 0.72)
    dot(x, y, 1.3, 'white')
    c.fillStyle = '#b2ddff99'
    c.fillRect(x - 4, y, 8, 0.5)
    c.fillRect(x, y - 5, 0.5, 10)
  }
}
export function Orbital() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (canvas.current) paint(canvas.current)
  }, [])
  return <canvas ref={canvas} className="orbital" aria-hidden="true" />
}
