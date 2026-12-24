import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

export type SpringConfig = {
  stiffness: number
  damping: number
  mass: number
  precision?: number
}

// Lightweight / micro-elements: dampingRatio ~0.78 (crisp micro-settle, strictly >= 0.75 anti-jelly)
export const SPRING_MICRO: SpringConfig = {
  stiffness: 420,
  damping: 32,
  mass: 1,
  precision: 0.01,
}

// Interactive controls / sliders / tab pills: dampingRatio ~0.84
export const SPRING_CONTROL: SpringConfig = {
  stiffness: 360,
  damping: 32,
  mass: 1,
  precision: 0.01,
}

// Macro containers / drawers / modals: critically damped (dampingRatio = 1.0, zero overshoot)
export const SPRING_MACRO: SpringConfig = {
  stiffness: 280,
  damping: 33.47,
  mass: 1,
  precision: 0.01,
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export type SpringState = { x: number; v: number }

export function stepSpring(
  state: SpringState,
  target: number,
  dtSec: number,
  cfg: SpringConfig,
): boolean {
  const dt = Math.min(Math.max(dtSec, 0.001), 0.032)
  const substeps = dt > 0.012 ? 2 : 1
  const h = dt / substeps
  for (let i = 0; i < substeps; i++) {
    const force = -cfg.stiffness * (state.x - target) - cfg.damping * state.v
    const accel = force / cfg.mass
    state.v += accel * h
    state.x += state.v * h
  }
  const eps = cfg.precision ?? 0.01
  if (Math.abs(state.x - target) < eps && Math.abs(state.v) < eps * 8) {
    state.x = target
    state.v = 0
    return true
  }
  return false
}

/**
 * Interruptible 2D spring driver for drag-and-drop ghosts with velocity-coupled micro-deformation.
 * Drives GPU transform directly via RAF without React re-renders per frame.
 */
export function useDragSpring(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  targetX: number,
  targetY: number,
) {
  const target = useRef({ x: targetX, y: targetY })
  const state = useRef({ x: targetX, y: targetY, vx: 0, vy: 0, init: false })

  useLayoutEffect(() => {
    target.current.x = targetX
    target.current.y = targetY
    if (active && ref.current && prefersReducedMotion()) {
      ref.current.style.transform = `translate3d(${targetX}px, ${targetY}px, 0) translate(-50%, -60%)`
    }
  }, [active, ref, targetX, targetY])

  useEffect(() => {
    const el = ref.current
    if (!active || !el) {
      state.current.init = false
      return
    }
    if (!state.current.init) {
      state.current = { x: target.current.x, y: target.current.y, vx: 0, vy: 0, init: true }
    }
    if (prefersReducedMotion()) return
    let raf = 0
    let last = performance.now()
    const sx: SpringState = { x: state.current.x, v: state.current.vx }
    const sy: SpringState = { x: state.current.y, v: state.current.vy }

    const tick = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      stepSpring(sx, target.current.x, dt, SPRING_MICRO)
      stepSpring(sy, target.current.y, dt, SPRING_MICRO)
      state.current.x = sx.x
      state.current.y = sy.x
      state.current.vx = sx.v
      state.current.vy = sy.v

      // Subtle velocity-coupled squash/stretch & tilt (strictly bounded, anti-jelly)
      const tilt = Math.max(-5.5, Math.min(5.5, sx.v * 0.0045))
      const speed = Math.min(1, Math.hypot(sx.v, sy.v) / 2600)
      const stretchX = 1 + speed * 0.035 * (Math.abs(sx.v) >= Math.abs(sy.v) ? 1 : -0.5)
      const stretchY = 1 + speed * 0.035 * (Math.abs(sy.v) > Math.abs(sx.v) ? 1 : -0.5)

      el.style.transform =
        `translate3d(${sx.x.toFixed(2)}px, ${sy.x.toFixed(2)}px, 0) ` +
        `translate(-50%, -60%) rotate(${tilt.toFixed(2)}deg) ` +
        `scale(${stretchX.toFixed(3)}, ${stretchY.toFixed(3)})`

      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [active, ref])
}
