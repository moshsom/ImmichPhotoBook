import { useMemo, useRef } from 'react'

const MIN_SWIPE = 44

/** 1 for the next page, -1 for the previous one, 0 when the movement was not a clear sideways swipe. */
export function swipeDirection(dx, dy) {
  if (Math.abs(dx) < MIN_SWIPE || Math.abs(dx) < Math.abs(dy) * 1.5) return 0
  return dx < 0 ? 1 : -1
}

/**
 * Finger gestures for a page on screen. Spread the result on the element around the page.
 * onSwipe(direction), onPinch(ratio), with onPinch(0, held) when two fingers land: held says the first one is on
 * something that moves by itself.
 * Anything marked data-drag moves by itself and never turns the page. A mouse is left alone.
 */
export function usePageGestures(actions) {
  const latest = useRef(actions)
  latest.current = actions
  return useMemo(() => {
    const points = new Map()
    let from = null, spread = 0, held = false
    const gap = () => { const [a, b] = [...points.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) }
    const lift = e => { points.delete(e.pointerId); if (points.size < 2) spread = 0 }
    return {
      onPointerDownCapture: e => {
        // Panels opened from the page count as inside it for React, but not for turning pages.
        if (e.pointerType === 'mouse' || !e.currentTarget.contains(e.target) || e.target.closest('dialog')) return
        if (e.isPrimary) { points.clear(); held = !!e.target.closest('[data-drag]') }
        points.set(e.pointerId, [e.clientX, e.clientY])
        from = points.size === 1 && !held && !e.target.closest('.page-tools') ? [e.clientX, e.clientY] : null
        if (points.size === 2) { spread = gap(); latest.current.onPinch?.(0, held) }
      },
      onPointerMoveCapture: e => {
        if (!points.has(e.pointerId)) return
        points.set(e.pointerId, [e.clientX, e.clientY])
        if (points.size === 2 && spread > 0) latest.current.onPinch?.(gap() / spread)
      },
      onPointerUpCapture: e => {
        const turn = from && points.has(e.pointerId) ? swipeDirection(e.clientX - from[0], e.clientY - from[1]) : 0
        from = null
        lift(e)
        if (turn) latest.current.onSwipe?.(turn)
      },
      onPointerCancelCapture: e => { from = null; lift(e) },
    }
  }, [])
}

/** Pulling the top of a bottom panel down closes it. */
export function usePullDown(close) {
  const from = useRef(null)
  return {
    onPointerDown: e => { from.current = e.pointerType !== 'mouse' && e.target.closest('.grip') ? e.clientY : null },
    onPointerUp: e => { if (from.current !== null && e.clientY - from.current > 40) close(); from.current = null },
    onPointerCancel: () => { from.current = null },
  }
}
