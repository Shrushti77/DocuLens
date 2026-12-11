/**
 * Real PDF renderer built on PDF.js.
 *
 * - Every page is rendered to a canvas from the actual uploaded file
 *   (`/api/document`), never a mock preview.
 * - Continuous scroll with virtualised page mounting: only pages near the
 *   viewport keep a canvas, so a 100-page file stays responsive.
 * - Zoom (25–400 %), fit-width / fit-page, page jump, in-document text search
 *   with highlighted match boxes, fullscreen, keyboard navigation.
 * - `page` prop is controlled: the assistant can drive the viewer to a page.
 */

import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Scan,
  X,
} from 'lucide-react'
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { cn } from '../../lib/cn'
import { toast } from '../../store/toasts'
import { Button } from '../ui/Button'
import { Tooltip } from '../ui/Tooltip'

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString()

export interface PdfViewerHandle {
  goToPage: (page: number) => void
  fitWidth: () => void
  fitPage: () => void
  zoomIn: () => void
  zoomOut: () => void
  search: (term: string) => void
  clearSearch: () => void
}

interface PdfViewerProps {
  source: string
  page: number | null
  onPageChange: (page: number) => void
  onDocumentLoaded?: (pages: number) => void
  className?: string
  compact?: boolean
}

interface MatchBox {
  page: number
  left: number
  top: number
  width: number
  height: number
}

const MIN_SCALE = 0.25
const MAX_SCALE = 4
const ZOOM_STEPS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 1.75, 2, 2.5, 3]

function PageCanvas({
  pdf,
  pageNumber,
  scale,
  highlight,
  containerWidth,
  fit,
  onVisible,
  register,
}: {
  pdf: PDFDocumentProxy
  pageNumber: number
  scale: number
  highlight: MatchBox[]
  containerWidth: number
  fit: 'free' | 'width' | 'page'
  onVisible: (page: number) => void
  register: (page: number, node: HTMLDivElement | null) => void
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(false)
  const [dims, setDims] = useState<{ w: number; h: number; baseW: number; baseH: number } | null>(null)
  const renderTaskRef = useRef<{ cancel: () => void; promise?: Promise<void> } | null>(null)
  // Serialises renders on this page: pdf.js keeps one intent state per page, so
  // starting a second render while the previous task is still unwinding leaves
  // the canvas permanently unpainted (seen as a white page under load).
  const pendingRef = useRef<Promise<void> | null>(null)
  const activeKeyRef = useRef<string>('')
  const lastKeyRef = useRef<string>('')
  const [rendered, setRendered] = useState(false)

  // Mount the canvas only when the page is near the viewport.
  useEffect(() => {
    const node = wrapRef.current
    if (!node) return
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setVisible(true)
            onVisible(pageNumber)
          }
        })
      },
      { rootMargin: '600px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [pageNumber, onVisible])

  // Render (or re-render) the page whenever scale / visibility changes.
  useEffect(() => {
    if (!visible) return
    let cancelled = false

    const render = async () => {
      if (pendingRef.current) {
        // Never block on a task that may be stuck in the pdf.js worker: a
        // bounded wait keeps the page recoverable under CPU pressure.
        await Promise.race([
          pendingRef.current.catch(() => undefined),
          new Promise((resolve) => window.setTimeout(resolve, 3_000)),
        ])
      }
      if (cancelled) return
      const page: PDFPageProxy = await pdf.getPage(pageNumber)
      if (cancelled) return
      const base = page.getViewport({ scale: 1 })
      const usableWidth = containerWidth > 0 ? containerWidth : 640
      const effectiveScale =
        fit === 'width' && usableWidth > 0
          ? Math.max(MIN_SCALE, Math.min(MAX_SCALE, (usableWidth - 40) / base.width))
          : fit === 'page'
            ? Math.max(MIN_SCALE, Math.min(MAX_SCALE, (usableWidth - 40) / base.width))
            : scale

      const viewport = page.getViewport({ scale: effectiveScale })
      setDims({ w: viewport.width, h: viewport.height, baseW: base.width, baseH: base.height })

      const canvas = canvasRef.current
      if (!canvas) return
      const context = canvas.getContext('2d', { alpha: false })
      if (!context) return

      const ratio = Math.min(window.devicePixelRatio || 1, 1.75)
      // Resizing a canvas clears it. If the geometry is identical and a paint
      // already completed, do nothing — otherwise a ResizeObserver wobble can
      // leave the page permanently white.
      const key = `${viewport.width.toFixed(1)}x${viewport.height.toFixed(1)}@${ratio}`
      // Same geometry already painted, or a render for this geometry is
      // already in flight -> never cancel and restart.
      if (key === lastKeyRef.current && rendered) return
      if (key === activeKeyRef.current) return
      activeKeyRef.current = key
      canvas.width = Math.floor(viewport.width * ratio)
      canvas.height = Math.floor(viewport.height * ratio)
      canvas.style.width = '100%'
      canvas.style.height = 'auto'
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, viewport.width, viewport.height)

      renderTaskRef.current?.cancel()
      const task = page.render({ canvasContext: context, viewport, canvas })
      renderTaskRef.current = task
      pendingRef.current = task.promise.catch(() => undefined)
      try {
        await task.promise
        if (!cancelled) {
          lastKeyRef.current = key
          activeKeyRef.current = ''
          setRendered(true)
        }
      } catch (error) {
        const name = (error as { name?: string })?.name
        if (name !== 'RenderingCancelledException') {
          console.error('PDF page render failed', error)
        }
        if (!cancelled) activeKeyRef.current = ''
      }
    }

    void render()
    // Watchdog: a paint can be lost when a task is cancelled mid-flight (panel
    // still settling, worker busy, GPU context reclaimed). Keep nudging until
    // this page has actually been painted, then stop.
    let attempts = 0
    const watchdog = window.setInterval(() => {
      if (cancelled || lastKeyRef.current || attempts >= 6) {
        window.clearInterval(watchdog)
        return
      }
      attempts += 1
      activeKeyRef.current = ''
      void render()
    }, 2_000)
    return () => {
      cancelled = true
      window.clearInterval(watchdog)
      activeKeyRef.current = ''
      renderTaskRef.current?.cancel()
    }
  }, [pdf, pageNumber, scale, visible, containerWidth, fit, rendered])

  return (
    <div
      ref={(node) => {
        wrapRef.current = node
        register(pageNumber, node)
      }}
      data-page={pageNumber}
      data-rendered={rendered ? 'true' : 'false'}
      className="relative mx-auto"
      style={{
        width: fit === 'free' && dims ? dims.w : '100%',
        maxWidth: '100%',
        // Reserve space before rendering to avoid scroll jumps.
        minHeight: dims ? undefined : 640,
        aspectRatio: dims ? undefined : '1 / 1.414',
      }}
    >
      <div
        className={cn(
          'relative overflow-hidden rounded-[3px] bg-white ring-1 ring-rule-2 transition-shadow',
          rendered ? 'shadow-lift' : 'shadow-raise',
        )}
      >
        {!rendered && (
          <div className="absolute inset-0 skeleton" aria-hidden>
            <span className="absolute inset-x-6 top-8 h-3 rounded bg-white/60" />
            <span className="absolute inset-x-6 top-14 h-3 w-2/3 rounded bg-white/60" />
          </div>
        )}
        <canvas ref={canvasRef} className="block h-auto w-full max-w-full" aria-label={`Page ${pageNumber}`} />
        {highlight.map((box, index) => (
          <span
            key={index}
            className="pointer-events-none absolute rounded-[2px] bg-amber-line/55 ring-1 ring-amber-ink/40 mix-blend-multiply"
            style={{
              left: `${box.left}%`,
              top: `${box.top}%`,
              width: `${box.width}%`,
              height: `${box.height}%`,
            }}
          />
        ))}
        <span className="pointer-events-none absolute bottom-1.5 right-2 rounded bg-ink-0/55 px-1.5 py-0.5 font-mono text-[9px] text-white/90">
          {pageNumber}
        </span>
      </div>
    </div>
  )
}

export const PdfViewer = forwardRef<PdfViewerHandle, PdfViewerProps>(function PdfViewer(
  { source, page, onPageChange, onDocumentLoaded, className, compact }, ref,
) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scale, setScale] = useState(1)
  const [fit, setFit] = useState<'free' | 'width' | 'page'>('width')
  const [containerWidth, setContainerWidth] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [matches, setMatches] = useState<MatchBox[]>([])
  const [matchIndex, setMatchIndex] = useState(0)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [searching, setSearching] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)

  const scrollRef = useRef<HTMLDivElement>(null)
  const pageNodes = useRef(new Map<number, HTMLDivElement>())
  const searchRef = useRef<HTMLInputElement>(null)
  const ignorePageProp = useRef(false)

  // ---- load document -----------------------------------------------------
  useEffect(() => {
    let cancelled = false
    const task = pdfjs.getDocument({ url: source, withCredentials: false })
    setError(null)
    setPdf(null)

    task.promise
      .then((doc) => {
        if (cancelled) return
        setPdf(doc)
        onDocumentLoaded?.(doc.numPages)
      })
      .catch((err: Error) => {
        if (cancelled) return
        setError(err.message || 'The PDF could not be opened.')
      })

    return () => {
      cancelled = true
      void task.destroy()
    }
  }, [source, onDocumentLoaded])

  // Measure available width for fit modes
  useEffect(() => {
    const node = scrollRef.current
    if (!node) return
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const rounded = Math.round(entry.contentRect.width)
        setContainerWidth((prev) => (Math.abs(prev - rounded) >= 2 ? rounded : prev))
      }
    })
    observer.observe(node)
    setContainerWidth(Math.round(node.clientWidth))
    return () => observer.disconnect()
  }, [])

  const register = useCallback((pageNumber: number, node: HTMLDivElement | null) => {
    if (node) pageNodes.current.set(pageNumber, node)
    else pageNodes.current.delete(pageNumber)
  }, [])

  const scrollToPage = useCallback((target: number, behavior: ScrollBehavior = 'smooth') => {
    const node = pageNodes.current.get(target)
    const container = scrollRef.current
    if (!node || !container) return
    const top = node.offsetTop - 16
    container.scrollTo({ top, behavior })
    setCurrentPage(target)
  }, [])

  // Controlled page changes coming from outside (e.g. a citation click)
  useEffect(() => {
    if (!page || !pdf) return
    const target = Math.min(Math.max(1, page), pdf.numPages)
    if (ignorePageProp.current) {
      ignorePageProp.current = false
      return
    }
    scrollToPage(target, 'smooth')
  }, [page, pdf, scrollToPage])

  const handleVisible = useCallback(
    (pageNumber: number) => {
      // Track the page closest to the top of the viewport.
      const container = scrollRef.current
      if (!container) return
      if (pageNumber === currentPage) return
      setCurrentPage((previous) => {
        if (pageNumber > previous + 1 || pageNumber < previous - 1) return previous
        ignorePageProp.current = true
        onPageChange(pageNumber)
        return pageNumber
      })
    },
    [currentPage, onPageChange],
  )

  // ---- zoom helpers ------------------------------------------------------
  const zoomBy = useCallback((direction: 1 | -1) => {
    setFit('free')
    setScale((prev) => {
      if (direction === 1) {
        const next = ZOOM_STEPS.find((step) => step > prev + 0.001)
        return next ?? Math.min(MAX_SCALE, prev + 0.25)
      }
      const lower = [...ZOOM_STEPS].reverse().find((step) => step < prev - 0.001)
      return lower ?? Math.max(MIN_SCALE, prev - 0.25)
    })
  }, [])

  const fitWidth = useCallback(() => setFit('width'), [])
  const fitPage = useCallback(() => setFit('page'), [])

  const effectiveScale = useMemo(() => {
    if (fit !== 'free') return scale
    return scale
  }, [fit, scale])

  // ---- search ------------------------------------------------------------
  const runSearch = useCallback(
    async (term: string) => {
      if (!pdf || !term.trim()) {
        setMatches([])
        return
      }
      setSearching(true)
      const found: MatchBox[] = []
      const needle = term.trim().toLowerCase()
      try {
        for (let p = 1; p <= pdf.numPages; p += 1) {
          const pdfPage = await pdf.getPage(p)
          const viewport = pdfPage.getViewport({ scale: 1 })
          const content = await pdfPage.getTextContent()
          for (const item of content.items) {
            const textItem = item as { str?: string; transform?: number[]; width?: number; height?: number }
            if (!textItem.str || !textItem.transform) continue
            if (!textItem.str.toLowerCase().includes(needle)) continue
            const transform = textItem.transform
            const e = transform[4]
            const f = transform[5]
            const height = textItem.height || Math.sqrt(transform[1] * transform[1] + transform[3] * transform[3]) || 10
            found.push({
              page: p,
              left: ((e / viewport.width) * 100),
              top: (((viewport.height - f - height) / viewport.height) * 100),
              width: Math.max(2, ((textItem.width || 40) / viewport.width) * 100),
              height: Math.max(1.2, (height / viewport.height) * 100),
            })
          }
          // Guard: text content of very large PDFs can be slow; stop early.
          if (found.length > 400) break
        }
        setMatches(found)
        setMatchIndex(0)
        if (found.length) {
          scrollToPage(found[0].page)
          toast.info(`${found.length} matches found`, `First match on page ${found[0].page}.`)
        } else {
          toast.info('No matches', `“${term}” does not appear in the document text layer.`)
        }
      } catch (err) {
        toast.error('Search failed', err instanceof Error ? err.message : 'Unknown error')
      } finally {
        setSearching(false)
      }
    },
    [pdf, scrollToPage],
  )

  const stepMatch = useCallback(
    (direction: 1 | -1) => {
      if (!matches.length) return
      const next = (matchIndex + direction + matches.length) % matches.length
      setMatchIndex(next)
      scrollToPage(matches[next].page)
    },
    [matches, matchIndex, scrollToPage],
  )

  // ---- imperative API ----------------------------------------------------
  useImperativeHandle(
    ref,
    () => ({
      goToPage: (p: number) => scrollToPage(p),
      fitWidth,
      fitPage,
      zoomIn: () => zoomBy(1),
      zoomOut: () => zoomBy(-1),
      search: (term: string) => {
        setSearchTerm(term)
        setSearchOpen(true)
        void runSearch(term)
      },
      clearSearch: () => {
        setMatches([])
        setSearchTerm('')
        setSearchOpen(false)
      },
    }),
    [scrollToPage, fitWidth, fitPage, zoomBy, runSearch],
  )

  // ---- fullscreen --------------------------------------------------------
  useEffect(() => {
    const handler = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', handler)
    return () => document.removeEventListener('fullscreenchange', handler)
  }, [])

  const toggleFullscreen = useCallback(async () => {
    const node = scrollRef.current?.closest('[data-pdf-shell]') as HTMLElement | null
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else if (node) await node.requestFullscreen()
    } catch {
      toast.error('Fullscreen unavailable', 'Your browser blocked the fullscreen request.')
    }
  }, [])

  // ---- keyboard ----------------------------------------------------------
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowRight' || event.key === 'PageDown') {
      event.preventDefault()
      if (matches.length) stepMatch(1)
      else if (pdf) scrollToPage(Math.min(pdf.numPages, currentPage + 1))
    }
    if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
      event.preventDefault()
      if (matches.length) stepMatch(-1)
      else scrollToPage(Math.max(1, currentPage - 1))
    }
    if (event.key === '+' || event.key === '=') zoomBy(1)
    if (event.key === '-') zoomBy(-1)
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      setSearchOpen(true)
      window.setTimeout(() => searchRef.current?.focus(), 30)
    }
  }

  const highlightFor = (pageNumber: number) => matches.filter((m) => m.page === pageNumber)

  return (
    <div
      data-pdf-shell
      className={cn('flex min-h-0 min-w-0 flex-col bg-paper-2', className)}
      onKeyDown={onKeyDown}
      tabIndex={-1}
    >
      {/* toolbar */}
      <div className="flex h-10 shrink-0 items-center gap-0.5 overflow-hidden border-b border-rule-1 bg-paper-0 px-2 sm:gap-1">
        <Tooltip label="Previous page">
          <button
            type="button"
            onClick={() => scrollToPage(Math.max(1, currentPage - 1))}
            disabled={!pdf || currentPage <= 1}
            className="rounded p-1.5 text-ink-2 transition-colors hover:bg-ink-0/[0.05] disabled:opacity-30"
            aria-label="Previous page"
          >
            <ChevronLeft size={14} />
          </button>
        </Tooltip>
        <div className="flex items-center gap-1 whitespace-nowrap font-mono text-[11px] text-ink-3">
          <input
            type="number"
            min={1}
            max={pdf?.numPages ?? 1}
            value={currentPage}
            onChange={(e) => {
              const value = Number(e.target.value)
              if (pdf && value >= 1 && value <= pdf.numPages) scrollToPage(value)
            }}
            className="w-10 rounded border border-rule-2 bg-paper-0 px-1 py-0.5 text-center text-[11px] text-ink-1 [appearance:textfield] focus:border-signal-400 focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
            aria-label="Page number"
          />
          <span className="text-ink-4">/ {pdf?.numPages ?? '—'}</span>
        </div>
        <Tooltip label="Next page">
          <button
            type="button"
            onClick={() => pdf && scrollToPage(Math.min(pdf.numPages, currentPage + 1))}
            disabled={!pdf || currentPage >= (pdf?.numPages ?? 1)}
            className="rounded p-1.5 text-ink-2 transition-colors hover:bg-ink-0/[0.05] disabled:opacity-30"
            aria-label="Next page"
          >
            <ChevronRight size={14} />
          </button>
        </Tooltip>

        <span className="mx-1 hidden h-4 w-px bg-rule-1 sm:block" aria-hidden />

        <Tooltip label="Zoom out" shortcut="−">
          <button
            type="button"
            onClick={() => zoomBy(-1)}
            disabled={!pdf}
            className="rounded p-1.5 text-ink-2 transition-colors hover:bg-ink-0/[0.05] disabled:opacity-30"
            aria-label="Zoom out"
          >
            <Minus size={14} />
          </button>
        </Tooltip>
        <span className="w-9 whitespace-nowrap text-center font-mono text-[10.5px] text-ink-3 max-sm:w-7">
          {fit === 'free' ? `${Math.round(scale * 100)}%` : fit === 'page' ? 'page' : 'width'}
        </span>
        <Tooltip label="Zoom in" shortcut="+">
          <button
            type="button"
            onClick={() => zoomBy(1)}
            disabled={!pdf}
            className="rounded p-1.5 text-ink-2 transition-colors hover:bg-ink-0/[0.05] disabled:opacity-30"
            aria-label="Zoom in"
          >
            <Plus size={14} />
          </button>
        </Tooltip>

        <div className="ml-1 hidden items-center gap-0.5 rounded-md border border-rule-1 p-0.5 sm:flex">
          <button
            type="button"
            onClick={fitWidth}
            aria-pressed={fit === 'width'}
            className={cn(
              'rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors',
              fit === 'width' ? 'bg-ink-0 text-paper-0' : 'text-ink-3 hover:text-ink-0',
            )}
            title="Fit to width"
          >
            W
          </button>
          <button
            type="button"
            onClick={fitPage}
            aria-pressed={fit === 'page'}
            className={cn(
              'rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors',
              fit === 'page' ? 'bg-ink-0 text-paper-0' : 'text-ink-3 hover:text-ink-0',
            )}
            title="Fit to page"
          >
            P
          </button>
          {fit !== 'free' && (
            <button
              type="button"
              onClick={() => { setFit('free'); setScale(1) }}
              className="rounded px-1 py-0.5 text-ink-3 hover:text-ink-0"
              title="Reset to 100%"
              aria-label="Reset zoom"
            >
              <RotateCcw size={11} />
            </button>
          )}
        </div>

        <div className="ml-auto flex items-center gap-0.5">
          <Tooltip label="Search document" shortcut="⌘F">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => !v)
                window.setTimeout(() => searchRef.current?.focus(), 30)
              }}
              aria-pressed={searchOpen}
              className={cn(
                'rounded p-1.5 transition-colors',
                searchOpen ? 'bg-signal-50 text-signal-700' : 'text-ink-2 hover:bg-ink-0/[0.05]',
              )}
              aria-label="Search document text"
            >
              <Search size={14} />
            </button>
          </Tooltip>
          <Tooltip label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="rounded p-1.5 text-ink-2 transition-colors hover:bg-ink-0/[0.05]"
              aria-label="Toggle fullscreen"
            >
              {fullscreen ? <Minimize size={14} /> : <Maximize size={14} />}
            </button>
          </Tooltip>
        </div>
      </div>

      {/* search bar */}
      {searchOpen && (
        <div className="flex shrink-0 items-center gap-2 border-b border-rule-1 bg-paper-1 px-2 py-1.5">
          <Search size={12} className="text-ink-4" />
          <input
            ref={searchRef}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (matches.length && searchTerm === searchTerm) stepMatch(e.shiftKey ? -1 : 1)
                else void runSearch(searchTerm)
              }
              if (e.key === 'Escape') setSearchOpen(false)
            }}
            placeholder="Find in document…"
            className="min-w-0 flex-1 bg-transparent text-[12px] text-ink-0 placeholder:text-ink-4 focus:outline-none"
            aria-label="Search in document"
          />
          <span className="font-mono text-[10px] text-ink-4">
            {searching ? 'scanning…' : matches.length ? `${matchIndex + 1}/${matches.length}` : '0/0'}
          </span>
          <button
            type="button"
            onClick={() => void runSearch(searchTerm)}
            className="rounded px-1.5 py-0.5 text-[11px] text-signal-700 hover:bg-signal-50"
          >
            Find
          </button>
          <button
            type="button"
            onClick={() => stepMatch(-1)}
            disabled={!matches.length}
            className="rounded p-1 text-ink-3 hover:bg-ink-0/[0.05] disabled:opacity-30"
            aria-label="Previous match"
          >
            <ChevronLeft size={12} />
          </button>
          <button
            type="button"
            onClick={() => stepMatch(1)}
            disabled={!matches.length}
            className="rounded p-1 text-ink-3 hover:bg-ink-0/[0.05] disabled:opacity-30"
            aria-label="Next match"
          >
            <ChevronRight size={12} />
          </button>
          <button
            type="button"
            onClick={() => { setMatches([]); setSearchTerm(''); setSearchOpen(false) }}
            className="rounded p-1 text-ink-3 hover:bg-ink-0/[0.05]"
            aria-label="Close search"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {/* pages */}
      <div
        ref={scrollRef}
        className="relative min-h-0 w-full min-w-0 flex-1 overflow-y-scroll overflow-x-auto scroll-smooth px-3 py-4 [scrollbar-gutter:stable]"
        aria-label="Document pages"
      >
        {error && (
          <div className="mx-auto mt-10 max-w-sm rounded-lg border border-rose-line bg-rose-soft p-4 text-center">
            <p className="text-[13px] font-medium text-rose-ink">The PDF could not be opened</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-rose-ink/80">{error}</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              onClick={() => setError(null)}
            >
              Dismiss
            </Button>
          </div>
        )}
        {!pdf && !error && (
          <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16">
            <span className="h-40 w-32 animate-pulse rounded bg-paper-3" />
            <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-ink-4">rendering document…</p>
          </div>
        )}
        {pdf && (
          <div className="mx-auto flex flex-col items-center gap-4">
            {Array.from({ length: pdf.numPages }, (_, i) => i + 1).map((pageNumber) => (
              <PageCanvas
                key={pageNumber}
                pdf={pdf}
                pageNumber={pageNumber}
                scale={effectiveScale}
                highlight={highlightFor(pageNumber)}
                containerWidth={containerWidth}
                fit={fit}
                onVisible={handleVisible}
                register={register}
              />
            ))}
            <div className="flex items-center gap-2 py-3 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-4">
              <Scan size={11} /> end of document · {pdf.numPages} pages
            </div>
          </div>
        )}
      </div>

      {!compact && (
        <div className="flex h-6 shrink-0 items-center justify-between border-t border-rule-1 bg-paper-0 px-3 font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-4">
          <span>pdf.js · actual page render</span>
          <span>
            {matches.length ? `${matches.length} text matches` : `page ${currentPage} of ${pdf?.numPages ?? '—'}`}
          </span>
        </div>
      )}
    </div>
  )
})
