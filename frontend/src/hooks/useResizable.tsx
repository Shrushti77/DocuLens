import { useCallback, useEffect, useRef, useState } from 'react'

interface Options {
  storageKey: string
  initial: number
  min: number
  max: number
  /** 'right' means dragging the right edge grows the panel (left-hand pane). */
  edge?: 'right' | 'left'
}

/**
 * Pointer-drag panel resizing with persistence.
 * Uses pointer capture so the drag keeps working over iframes/canvases, and
 * writes the final width to localStorage so the layout survives a reload.
 */
export function useResizable({ storageKey, initial, min, max, edge = 'left' }: Options) {
  const [width, setWidth] = useState<number>(() => {
    if (typeof window === 'undefined') return initial
    const stored = Number(window.localStorage.getItem(storageKey))
    return Number.isFinite(stored) && stored >= min && stored <= max ? stored : initial
  })
  const [dragging, setDragging] = useState(false)
  const startRef = useRef({ x: 0, width: initial })

  const clamp = useCallback((value: number) => Math.min(max, Math.max(min, value)), [max, min])

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault()
      ;(event.target as HTMLElement).setPointerCapture(event.pointerId)
      startRef.current = { x: event.clientX, width }
      setDragging(true)
      document.documentElement.classList.add('is-resizing')
    },
    [width],
  )

  useEffect(() => {
    if (!dragging) return
    const move = (event: PointerEvent) => {
      const delta = edge === 'right' ? event.clientX - startRef.current.x : startRef.current.x - event.clientX
      setWidth(clamp(startRef.current.width + delta))
    }
    const up = () => {
      setDragging(false)
      document.documentElement.classList.remove('is-resizing')
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      document.documentElement.classList.remove('is-resizing')
    }
  }, [dragging, edge, clamp])

  useEffect(() => {
    if (!dragging) window.localStorage.setItem(storageKey, String(width))
  }, [width, dragging, storageKey])

  const reset = useCallback(() => setWidth(initial), [initial])

  return { width, setWidth: (v: number) => setWidth(clamp(v)), dragging, onPointerDown, reset }
}

/** Splitter element with keyboard support (←/→ adjust by 16 px). */
export function ResizeHandle({
  onPointerDown,
  label,
  onNudge,
}: {
  onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void
  label: string
  onNudge: (direction: -1 | 1) => void
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          onNudge(-1)
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          onNudge(1)
        }
      }}
      className="group relative w-[5px] shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-signal-200/60 focus-visible:bg-signal-300"
    >
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-rule-1 transition-colors group-hover:bg-signal-400" />
      <span className="absolute left-1/2 top-1/2 h-8 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-rule-2 opacity-0 transition-opacity group-hover:opacity-100" />
    </div>
  )
}
