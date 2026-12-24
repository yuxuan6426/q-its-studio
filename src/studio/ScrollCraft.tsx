import { useEffect, useRef } from 'react'

const FADE_SELECTORS =
  '.book-panel, .sheet-list, .r-side-body, .copilot-chat, .panel-controls, .modal-body, .saved-score'

function updateFade(el: Element) {
  if (!(el instanceof HTMLElement)) return
  const max = el.scrollHeight - el.clientHeight
  if (max <= 10) {
    if (el.hasAttribute('data-scroll-fade')) el.removeAttribute('data-scroll-fade')
    return
  }
  const top = el.scrollTop > 6
  const bottom = el.scrollTop < max - 6
  const next = top && bottom ? 'both' : top ? 'top' : bottom ? 'bottom' : 'none'
  if (el.getAttribute('data-scroll-fade') !== next) el.setAttribute('data-scroll-fade', next)
}

function getHeaderBottom(): number {
  const header = document.querySelector('.s-nav, .topbar')
  return header ? Math.round(header.getBoundingClientRect().bottom) : 45
}

export function ScrollCraft() {
  const progressRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let hideTimer = 0
    let rafId = 0
    let scanTimer = 0

    const syncProgress = () => {
      const bar = progressRef.current
      if (!bar) return
      const de = document.documentElement
      const max = de.scrollHeight - window.innerHeight
      const top = getHeaderBottom()
      bar.style.top = `${Math.max(0, top - 1)}px`
      if (max > 32 && window.scrollY > 2) {
        const ratio = Math.min(1, Math.max(0, window.scrollY / max))
        bar.style.transform = `scaleX(${ratio.toFixed(4)})`
        bar.style.opacity = '1'
      } else {
        bar.style.transform = 'scaleX(0)'
        bar.style.opacity = '0'
      }
    }

    const scanFades = () => {
      document.querySelectorAll(FADE_SELECTORS).forEach(updateFade)
      syncProgress()
    }

    const showThumbFor = (target: EventTarget | null) => {
      const thumb = thumbRef.current
      if (!thumb) return
      const isDoc =
        target === document || target === document.documentElement || target === document.body
      const headerBottom = getHeaderBottom()

      let scrollTop = 0
      let scrollHeight = 0
      let clientHeight = 0
      let trackTop = headerBottom + 6
      let trackBottom = window.innerHeight - 6
      let rightEdge = window.innerWidth - 5

      if (isDoc) {
        const de = document.documentElement
        scrollTop = window.scrollY
        scrollHeight = de.scrollHeight
        clientHeight = window.innerHeight
      } else if (target instanceof HTMLElement) {
        if (target.scrollHeight <= target.clientHeight + 4) return
        const rect = target.getBoundingClientRect()
        if (rect.width < 40 || rect.height < 60) return
        scrollTop = target.scrollTop
        scrollHeight = target.scrollHeight
        clientHeight = target.clientHeight
        trackTop = Math.max(rect.top, headerBottom) + 6
        trackBottom = Math.min(rect.bottom, window.innerHeight) - 6
        rightEdge = Math.min(rect.right, window.innerWidth) - 5
        updateFade(target)
      } else {
        return
      }

      const maxScroll = scrollHeight - clientHeight
      const trackHeight = trackBottom - trackTop
      if (maxScroll <= 4 || trackHeight < 40) return

      const thumbHeight = Math.max(28, Math.min(trackHeight * 0.62, (clientHeight / scrollHeight) * trackHeight))
      const ratio = Math.min(1, Math.max(0, scrollTop / maxScroll))
      const thumbY = trackTop + ratio * (trackHeight - thumbHeight)

      thumb.style.height = `${Math.round(thumbHeight)}px`
      thumb.style.transform = `translate3d(${Math.round(rightEdge - 3.5)}px, ${Math.round(thumbY)}px, 0)`
      thumb.classList.add('visible')

      window.clearTimeout(hideTimer)
      hideTimer = window.setTimeout(() => {
        thumb.classList.remove('visible')
      }, 780)
    }

    const onScroll = (e: Event) => {
      const target = e.target
      if (rafId) window.cancelAnimationFrame(rafId)
      rafId = window.requestAnimationFrame(() => {
        rafId = 0
        syncProgress()
        showThumbFor(target)
      })
    }

    const scheduleScan = () => {
      window.clearTimeout(scanTimer)
      scanTimer = window.setTimeout(scanFades, 90)
    }

    const observer = new MutationObserver(scheduleScan)
    observer.observe(document.body, { childList: true, subtree: true })

    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    window.addEventListener('resize', scheduleScan, { passive: true })
    window.addEventListener('hashchange', scheduleScan, { passive: true })
    scanFades()

    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', onScroll, { capture: true })
      window.removeEventListener('resize', scheduleScan)
      window.removeEventListener('hashchange', scheduleScan)
      window.clearTimeout(hideTimer)
      window.clearTimeout(scanTimer)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [])

  return (
    <>
      <div className="q-scroll-progress" ref={progressRef} aria-hidden="true" />
      <div className="q-scroll-thumb" ref={thumbRef} aria-hidden="true" />
    </>
  )
}
