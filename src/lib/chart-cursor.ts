import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

/** Each chart is one generous touch/keyboard target. Buckets are selected at the nearest x
 * coordinate, not by requiring a tap on a narrow bar or tiny SVG circle. */
export function nearestChartIndex(ratio: number, count: number, position: 'centers' | 'endpoints') {
  const index = position === 'centers' ? Math.floor(ratio * count) : Math.round(ratio * (count - 1))
  return Math.max(0, Math.min(count - 1, index))
}

export function useChartCursor(count: number, position: 'centers' | 'endpoints', toggleOnTap = false) {
  const [selected, setSelected] = useState<number | null>(null)
  const activeIndex = selected !== null && selected < count ? selected : null
  const drag = useRef<number | null>(null)

  function selectAtPointer(event: PointerEvent<HTMLDivElement>, toggle = false) {
    const bounds = event.currentTarget.getBoundingClientRect()
    if (!bounds.width || count === 0) return
    const index = nearestChartIndex((event.clientX - bounds.left) / bounds.width, count, position)
    setSelected((previous) => toggle && previous === index ? null : index)
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return
    // Don't hand the gesture to the period pager: horizontal dragging here inspects the chart.
    event.stopPropagation()
    drag.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    selectAtPointer(event, toggleOnTap)
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (drag.current !== event.pointerId) return
    event.stopPropagation()
    selectAtPointer(event)
  }

  function endPointer(event: PointerEvent<HTMLDivElement>) {
    if (drag.current !== event.pointerId) return
    event.stopPropagation()
    drag.current = null
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') { setSelected(null); return }
    let next: number
    const index = activeIndex ?? 0
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = index - 1
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = index + 1
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = count - 1
    else if (event.key === 'Enter' || event.key === ' ') next = index
    else return
    event.preventDefault()
    setSelected(Math.max(0, Math.min(count - 1, next)))
  }

  function sliderProps(label: string, valueText: string) {
    return {
      role: 'slider', tabIndex: 0, 'aria-label': label,
      'aria-valuemin': 1, 'aria-valuemax': count, 'aria-valuenow': (activeIndex ?? 0) + 1,
      'aria-valuetext': valueText,
      onPointerDown, onPointerMove, onPointerUp: endPointer, onPointerCancel: endPointer, onLostPointerCapture: endPointer, onKeyDown,
    }
  }

  return { activeIndex, sliderProps }
}
