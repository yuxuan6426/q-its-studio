// All audio is synthesized locally. The sound maps the ideal state in the
// chosen readout basis, never a reconstruction from measured counts.
import { asKey, linked, ordered, pending, validScore, type Score, type Note } from './score.ts'
import { probabilities, state, type State } from './wave.ts'

export const mixes = { blend: '合奏', wave: '只听状态', keys: '只听门序' } as const
export type Mix = keyof typeof mixes
export const rateHz = 24000
const intervals = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31, 33]
export const names = [
  'D3',
  'E3',
  'F♯3',
  'A3',
  'B3',
  'D4',
  'E4',
  'F♯4',
  'A4',
  'B4',
  'D5',
  'E5',
  'F♯5',
  'A5',
  'B5',
]
export const pitch = (i: number) => 440 * 2 ** ((intervals[i % intervals.length] - 19) / 12)
const round = (x: number) => Math.round(x * 1e12) / 1e12
export function voices(v: State) {
  const levels = probabilities(v)
  const tones = levels
    .map((p, i) => ({ p: round(p), i }))
    .filter((t) => t.p > 1e-6)
    .sort((a, b) => b.p - a.p || a.i - b.i)
    .slice(0, 8)
  if (!tones.length) throw Error('声音需要有效的非零振幅。')
  const angle = (i: number) => Math.atan2(v[2 * i + 1], v[2 * i])
  // Match the chart's first populated bit string even if it falls
  // outside the eight loudest voices.
  const ref = angle(levels.findIndex((p) => p > 1e-10))
  return tones.map(({ p, i }) => {
    const delta = angle(i) - ref
    // Both sine and cosine matter. A +π/2 and a −π/2 rotation should
    // not sound identical even though their Z probabilities can agree.
    const c = round(Math.cos(delta)),
      s = round(Math.sin(delta))
    return {
      i,
      p,
      f: pitch(i),
      key: i % names.length,
      gain: Math.sqrt(p),
      second: 0.215 - 0.18 * c,
      third: 0.16 + 0.145 * s,
      pan: (((i * 7) % 13) - 6) * 0.065,
      phase: (((Math.atan2(s || 0, c) * 180) / Math.PI + 540) % 360) - 180,
    }
  })
}
export function gateSound(g: Note) {
  const linkedGate = linked(g.op)
  const degree = ['X', 'Y', 'Z'].includes(g.op)
    ? 1
    : linkedGate
      ? 3
      : /S|T/.test(g.op)
        ? 2
        : g.op.startsWith('R')
          ? 4
          : 0
  return {
    i: g.q,
    key: (g.q * 2 + degree) % names.length,
    f: pitch(g.q * 2 + degree),
    second: linkedGate ? 0.48 : 0.24,
    third: linkedGate ? 0.22 : 0.09,
    pan: (g.q - 2.5) * 0.2,
    partner: linkedGate ? g.to : null,
  }
}
export function chords(s: Score) {
  if (!validScore(s, true)) throw Error('谱面超出范围。')
  const notes = ordered(s.notes).filter((g) => !pending(g))
  return Array.from({ length: s.steps }, (_, at) => ({
    keys: notes.filter((g) => g.at === at).map(gateSound),
    tones: voices(state(s, true, at + 1, 0, true)),
  }))
}
type Tone = { f: number; second: number; third: number; pan: number }
type BufferPair = { left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> }
function stereo(n: number): BufferPair {
  return { left: new Float32Array(n), right: new Float32Array(n) }
}
const size = 8192,
  mask = size - 1
const sine = Float32Array.from({ length: size }, (_, i) => Math.sin((2 * Math.PI * i) / size))
// Render each voice at a fixed frame offset without additional timers. The
// last few milliseconds fade to zero so the buffer can loop without clicks.
function synth(
  { left, right }: BufferPair,
  voice: Tone,
  peak: number,
  offset: number,
  span: number,
  percussion = false,
) {
  const origin = Math.round(offset * rateHz)
  const frames = Math.min(left.length - origin, Math.round(span * rateHz))
  if (frames <= 1 || peak < 1e-5) return
  const ramp = Math.min((percussion ? 0.003 : 0.014) * rateHz, frames / 3)
  const fade = Math.min(0.055 * rateHz, frames / 3)
  const dl = Math.sqrt((1 - voice.pan) / 2) * peak,
    dr = Math.sqrt((1 + voice.pan) / 2) * peak
  const step = (voice.f * size) / rateHz
  const decay = Math.exp(-(percussion ? 6.5 : 3.8) / frames)
  let env = 1,
    phase = 0
  for (let k = 0; k < frames; k++) {
    const a = Math.min(1, k / ramp, (frames - 1 - k) / fade) * env
    const i = phase | 0
    const x =
      a *
      (sine[i & mask] + env * (voice.second * sine[(i * 2) & mask] + voice.third * sine[(i * 3) & mask]))
    left[origin + k] += x * dl
    right[origin + k] += x * dr
    env *= decay
    phase += step
  }
}
// A brief audition of a prepared state. The same harmonic and phase
// mapping as the main piano roll, without any percussion from the gates.
export function chord(v: State) {
  const length = rateHz
  const pcm = stereo(length)
  const all = voices(v)
  all.forEach((voice, k) => synth(pcm, voice, 0.48 * voice.gain, k * 0.018, 0.85))
  for (let i = 0; i < length; i++) {
    const gain = 1 / (1 + Math.max(Math.abs(pcm.left[i]), Math.abs(pcm.right[i])))
    pcm.left[i] *= gain
    pcm.right[i] *= gain
  }
  return pcm
}
export function render(s: Score, bpm: number, mix: Mix) {
  if (!Number.isInteger(bpm) || bpm < 48 || bpm > 180 || !Object.hasOwn(mixes, mix))
    throw Error('试听参数无效。')
  const timeline = chords(s)
  const beat = 60 / bpm
  const samples = Math.round(s.steps * beat * rateHz)
  const pcm = stereo(samples)
  for (const [at, item] of timeline.entries()) {
    if (mix !== 'keys' && (!at || item.keys.length)) {
      let next = at + 1
      while (next < timeline.length && !timeline[next].keys.length) next++
      const span = Math.min((next - at + 0.55) * beat, 2.8)
      item.tones.forEach((voice, k) =>
        synth(pcm, voice, (mix === 'wave' ? 0.47 : 0.38) * voice.gain, at * beat + k * 0.011, span),
      )
    }
    if (mix !== 'wave')
      for (const key of item.keys) {
        const strike = (mix === 'keys' ? 0.52 : 0.235) / Math.sqrt(item.keys.length)
        synth(pcm, key, strike, at * beat, Math.min(beat, 0.4), true)
        if (key.partner !== null)
          synth(
            pcm,
            { ...key, f: pitch(key.partner * 2 + 3), pan: (key.partner - 2.5) * 0.2 },
            strike * 0.84,
            at * beat + Math.min(0.102, beat / 4),
            0.29,
            true,
          )
      }
  }
  for (let i = 0; i < samples; i++) {
    const a = pcm.left[i],
      b = pcm.right[i]
    const gain = 1 / (1 + 0.95 * Math.max(Math.abs(a), Math.abs(b)))
    pcm.left[i] = a * gain
    pcm.right[i] = b * gain
  }
  return { ...pcm, samples, seconds: samples / rateHz, timeline }
}
export type Recording = ReturnType<typeof render>

// PCM16LE, two channels. The same bounded floating-point samples drive
// Web Audio and this portable render, including all leading and empty beats.
export function wav(song: Recording) {
  const { samples, left, right } = song
  const buffer = new ArrayBuffer(44 + samples * 4)
  const view = new DataView(buffer)
  const tag = (at: number, name: string) =>
    [...name].forEach((s, k) => view.setUint8(at + k, s.charCodeAt(0)))
  tag(0, 'RIFF')
  view.setUint32(4, buffer.byteLength - 8, true)
  tag(8, 'WAVE')
  tag(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 2, true)
  view.setUint32(24, rateHz, true)
  view.setUint32(28, rateHz * 4, true)
  view.setUint16(32, 4, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, samples * 4, true)
  for (let k = 0; k < samples; k++) {
    view.setInt16(44 + 4 * k, Math.round(left[k] * 32767), true)
    view.setInt16(46 + 4 * k, Math.round(right[k] * 32767), true)
  }
  return buffer
}
export function position(offset: number, elapsed: number, seconds: number, repeat: boolean) {
  const u = Math.max(0, offset + elapsed / seconds)
  return repeat ? u % 1 : Math.min(u, 1)
}
export class Instrument {
  ctx?: AudioContext
  active?: { stop: () => void; fraction: () => number }
  memo?: { key: string; song: Recording }
  taps = new Set<AudioBufferSourceNode>()
  start() {
    try {
      if (!this.ctx || this.ctx.state === 'closed')
        this.ctx = new AudioContext({ latencyHint: 'interactive' })
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
      return true
    } catch {
      return false
    }
  }
  get(s: Score, bpm: number, mix: Mix) {
    const key = asKey(s) + ':' + s.steps + ':' + bpm + ':' + mix
    if (this.memo?.key !== key) this.memo = { key, song: render(s, bpm, mix) }
    return this.memo.song
  }
  stop() {
    this.active?.stop()
    this.active = undefined
    for (const x of this.taps)
      try {
        x.stop()
      } catch {
        /* already over */
      }
    this.taps.clear()
  }
  close() {
    this.stop()
    this.memo = undefined
    if (this.ctx) void this.ctx.close().catch(() => {})
    this.ctx = undefined
  }
  create(pcm: BufferPair) {
    const ctx = this.ctx!
    const source = ctx.createBufferSource(),
      buffer = ctx.createBuffer(2, pcm.left.length, rateHz)
    buffer.copyToChannel(pcm.left, 0)
    buffer.copyToChannel(pcm.right, 1)
    source.buffer = buffer
    return source
  }
  play(s: Score, bpm: number, mix: Mix, offset: number, repeat: boolean, muted: boolean) {
    this.stop()
    const ctx = !muted && this.start() ? this.ctx : undefined
    if (!ctx) {
      const start = performance.now(),
        seconds = (60 * s.steps) / bpm
      return (this.active = {
        stop: () => {},
        fraction: () => position(offset, (performance.now() - start) / 1000, seconds, repeat),
      })
    }
    const song = this.get(s, bpm, mix)
    const source = this.create(song),
      gain = ctx.createGain()
    source.connect(gain)
    gain.connect(ctx.destination)
    source.loop = repeat
    const t = ctx.currentTime + 0.012
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(1, t + 0.01)
    let ended = false
    source.onended = () => {
      ended = true
      source.disconnect()
      gain.disconnect()
    }
    source.start(t, Math.max(0, Math.min(0.999999, offset)) * song.seconds)
    return (this.active = {
      fraction: () => position(offset, Math.max(0, ctx.currentTime - t), song.seconds, repeat),
      stop: () => {
        if (ended) return
        const now = ctx.currentTime
        gain.gain.cancelScheduledValues(now)
        gain.gain.setTargetAtTime(0, now, 0.002)
        try {
          source.stop(now + 0.014)
        } catch {
          /* already over */
        }
      },
    })
  }
  one(pcm: BufferPair) {
    if (!this.start()) return
    const source = this.create(pcm)
    if (this.taps.size >= 5) this.taps.values().next().value?.stop()
    source.onended = () => {
      source.disconnect()
      this.taps.delete(source)
    }
    source.connect(this.ctx!.destination)
    this.taps.add(source)
    source.start()
  }
  tap(q: number, i: number) {
    const pcm = stereo(8100)
    synth(pcm, { f: pitch(q * 2 + (i % 5)), second: 0.18, third: 0.075, pan: 0 }, 0.32, 0, 0.33, true)
    this.one(pcm)
  }
  chord(v: State, seconds: number) {
    const pcm = stereo(Math.round((seconds + 0.085) * rateHz))
    voices(v).forEach((voice, i) => synth(pcm, voice, 0.43 * voice.gain, i * 0.011, seconds))
    this.one(pcm)
  }
  audition(s: Score, at: number, mix: Mix) {
    if (mix === 'wave') {
      this.chord(state(s, true, at + 1, 0, true), 0.46)
      return
    }
    const item = chords(s)[at],
      pcm = stereo(14880)
    if (mix === 'blend')
      item.tones.forEach((voice, i) => synth(pcm, voice, 0.38 * voice.gain, i * 0.011, 0.52))
    for (const key of item.keys) {
      const strike = (mix === 'keys' ? 0.52 : 0.235) / Math.sqrt(item.keys.length)
      synth(pcm, key, strike, 0, 0.36, true)
      if (key.partner !== null)
        synth(
          pcm,
          { ...key, f: pitch(key.partner * 2 + 3), pan: (key.partner - 2.5) * 0.2 },
          strike * 0.84,
          0.1,
          0.3,
          true,
        )
    }
    this.one(pcm)
  }
}
