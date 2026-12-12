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
  highlightCitation: (page: number, quote: string) => void
  clearSearch: () => void
}

interface PdfViewerProps {
  source: string
  page: number | null
  quote?: string | null
  onPageChange: (page: number) => void
  onDocumentLoaded?: (pages: number) => void
  className?: string
  compact?: boolean
}

interface MatchBox {
  page: number
  group: number
  left: number
  top: number
  width: number
  height: number
}

const MIN_SCALE = 0.25
const MAX_SCALE = 4
const ZOOM_STEPS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 1.75, 2, 2.5, 3]

function normaliseSearchText(value: string): { text: string; offsets: number[] } {
  const chars: string[] = []
  const offsets: number[] = []
  let sourceOffset = 0
  let previousSpace = false
  for (const sourceChar of value) {
    const normal = sourceChar.normalize('NFKC').toLowerCase()
    if (/\s/u.test(sourceChar)) {
      if (chars.length && !previousSpace) {
        chars.push(' ')
        offsets.push(sourceOffset)
      }
      previousSpace = true
      sourceOffset += sourceChar.length
      continue
    }
    previousSpace = false
    for (const char of normal) {
      if (/\s/u.test(char)) {
        if (chars.length && !previousSpace) {
          chars.push(' ')
          offsets.push(sourceOffset)
        }
        previousSpace = true
      } else {
        chars.push(char)
        offsets.push(sourceOffset)
      }
    }
    sourceOffset += sourceChar.length
  }
  while (chars.at(-1) === ' ') {
    chars.pop()
    offsets.pop()
  }
  return { text: chars.join(''), offsets }
}

function matchTextItems(
  pageNumber: number,
  viewport: { width: number; height: number },
  items: Array<{ str?: string; transform?: number[]; width?: number; height?: number; hasEOL?: boolean }>,
  term: string,
  firstGroup: number,
): { boxes: MatchBox[]; groupCount: number } {
  const parts: Array<{ item: typeof items[number]; start: number; end: number }> = []
  const owners: number[] = []
  let source = ''
  for (const item of items) {
    if (!item.str || !item.transform) continue
    if (source && !/\s$/.test(source)) {
      source += ' '
      owners.push(-1)
    }
    const start = source.length
    source += item.str
    for (let index = 0; index < item.str.length; index += 1) owners.push(parts.length)
    const end = source.length
    parts.push({ item, start, end })
    source += item.hasEOL ? '\n' : ' '
    owners.push(-1)
  }

  const haystack = normaliseSearchText(source)
  const needle = normaliseSearchText(term.trim()).text.trim()
  if (!needle) return { boxes: [], groupCount: 0 }
  const boxes: MatchBox[] = []
  let from = 0
  let group = firstGroup
  while (from < haystack.text.length) {
    const found = haystack.text.indexOf(needle, from)
    if (found < 0) break
    const sourceStart = haystack.offsets[found]
    const sourceEnd = haystack.offsets[found + needle.length - 1]
    const itemIndexes = new Set<number>()
    for (let position = sourceStart; position <= sourceEnd; position += 1) {
      const owner = owners[position]
      if (owner >= 0) itemIndexes.add(owner)
    }
    let added = false
    for (const itemIndex of itemIndexes) {
      const item = parts[itemIndex]?.item
      const transform = item?.transform
      if (!item || !transform) continue
      const e = transform[4]
      const f = transform[5]
      const height = item.height || Math.sqrt(transform[1] * transform[1] + transform[3] * transform[3]) || 10
      boxes.push({
        page: pageNumber,
        group,
        left: (e / viewport.width) * 100,
        top: ((viewport.height - f - height) / viewport.height) * 100,
        width: Math.max(1, ((item.width || 40) / viewport.width) * 100),
        height: Math.max(1, (height / viewport.height) * 100),
      })
      added = true
    }
    if (added) group += 1
    from = found + Math.max(1, needle.length)
  }
  return { boxes, groupCount: group - firstGroup }
}

function PageCanvas({
  pdf,
  pageNumber,
  scale,
  highlight,
  activeGroup,
  containerWidth,
  containerHeight,
  fit,
  onVisible,
  register,
}: {
  pdf: PDFDocumentProxy
  pageNumber: number
  scale: number
  highlight: MatchBox[]
  activeGroup: number | null
  containerWidth: number
  containerHeight: number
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
          } else {
            setVisible(false)
            setRendered(false)
            lastKeyRef.current = ''
            activeKeyRef.current = ''
            renderTaskRef.current?.cancel()
            // Release the large backing store when a page leaves the buffered
            // viewport; its aspect-ratio placeholder preserves scroll geometry.
            if (canvasRef.current) {
              canvasRef.current.width = 0
              canvasRef.current.height = 0
            }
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
      let page: PDFPageProxy
      try {
        page = await pdf.getPage(pageNumber)
      } catch (error) {
        // Closing a viewer can destroy PDF.js's transport before this passive
        // effect has cleaned up, so the cancellation flag may not have flipped
        // yet. Ignore that specific teardown; report genuine page-read errors.
        const message = error instanceof Error ? error.message : String(error)
        if (!cancelled && !/transport destroyed/i.test(message)) {
          console.error('PDF page load failed', error)
        }
        return
      }
      if (cancelled) return
      const base = page.getViewport({ scale: 1 })
      const usableWidth = containerWidth > 0 ? containerWidth : 640
      const usableHeight = containerHeight > 0 ? containerHeight : 720
      const widthScale = (usableWidth - 40) / base.width
      const pageScale = Math.min(widthScale, (usableHeight - 32) / base.height)
      const effectiveScale =
        fit === 'width'
          ? Math.max(MIN_SCALE, Math.min(MAX_SCALE, widthScale))
          : fit === 'page'
            ? Math.max(MIN_SCALE, Math.min(MAX_SCALE, pageScale))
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
  }, [pdf, pageNumber, scale, visible, containerWidth, containerHeight, fit, rendered])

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
        aspectRatio: dims ? `${dims.w} / ${dims.h}` : '1 / 1.414',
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
            className={cn(
              'pointer-events-none absolute rounded-[2px] mix-blend-multiply',
              box.group === activeGroup
                ? 'bg-amber-ink/35 ring-2 ring-amber-ink/80'
                : 'bg-amber-line/45 ring-1 ring-amber-ink/30',
            )}
            style={{
              left: `${box.left}%`,
              top: `${box.top}%`,
              width: `${box.width}%`,
              height: `${box.height}%`,
            }}
          />
        ))}
        <span className="pointer-events-none absolute bottom-1.5 right-2 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[9px] text-white/90">
          {pageNumber}
        </span>
      </div>
    </div>
  )
}

export const PdfViewer = forwardRef<PdfViewerHandle, PdfViewerProps>(function PdfViewer(
  { source, page, quote, onPageChange, onDocumentLoaded, className, compact }, ref,
) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scale, setScale] = useState(1)
  const [fit, setFit] = useState<'free' | 'width' | 'page'>('width')
  const [containerWidth, setContainerWidth] = useState(0)
  const [containerHeight, setContainerHeight] = useState(0)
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
  const currentPageRef = useRef(1)
  const lastCitationQuote = useRef<string | null>(null)
  const lastSearchTerm = useRef('')
  const searchRequest = useRef(0)

  // ---- load document -----------------------------------------------------
  useEffect(() => {
    let cancelled = false
    const task = pdfjs.getDocument({ url: source, withCredentials: false })
    searchRequest.current += 1
    lastSearchTerm.current = ''
    lastCitationQuote.current = null
    setMatches([])
    setMatchIndex(0)
    setSearchTerm('')
    setSearching(false)
    currentPageRef.current = 1
    setCurrentPage(1)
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
        const width = Math.round(entry.contentRect.width)
        const height = Math.round(entry.contentRect.height)
        setContainerWidth((prev) => (Math.abs(prev - width) >= 2 ? width : prev))
        setContainerHeight((prev) => (Math.abs(prev - height) >= 2 ? height : prev))
      }
    })
    observer.observe(node)
    setContainerWidth(Math.round(node.clientWidth))
    setContainerHeight(Math.round(node.clientHeight))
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
    currentPageRef.current = target
    setCurrentPage(target)
    onPageChange(target)
  }, [onPageChange])

  // Controlled page changes coming from outside (e.g. a citation click).
  // Compare against the local page ref so parent updates caused by ordinary
  // scrolling do not snap the viewer back to the top of the same page.
  useEffect(() => {
    if (!page || !pdf) return
    const target = Math.min(Math.max(1, page), pdf.numPages)
    if (target === currentPageRef.current) return
    scrollToPage(target, 'smooth')
  }, [page, pdf, scrollToPage])

  const handleVisible = useCallback(
    (pageNumber: number) => {
      const container = scrollRef.current
      if (!container) return
      const bounds = container.getBoundingClientRect()
      let activePage = pageNumber
      let nearestDistance = Number.POSITIVE_INFINITY
      pageNodes.current.forEach((node, candidate) => {
        const rect = node.getBoundingClientRect()
        if (rect.bottom <= bounds.top || rect.top >= bounds.bottom) return
        const distance = Math.abs(rect.top - bounds.top - 16)
        if (distance < nearestDistance) {
          activePage = candidate
          nearestDistance = distance
        }
      })
      if (activePage === currentPageRef.current) return
      currentPageRef.current = activePage
      setCurrentPage(activePage)
      onPageChange(activePage)
    },
    [onPageChange],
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
    async (term: string, targetPage?: number, announce = true) => {
      const query = term.trim()
      if (!pdf || !query) {
        searchRequest.current += 1
        lastSearchTerm.current = ''
        setMatches([])
        setMatchIndex(0)
        setSearching(false)
        return
      }
      const requestId = ++searchRequest.current
      lastSearchTerm.current = normaliseSearchText(query).text
      setMatches([])
      setMatchIndex(0)
      setSearching(true)
      const found: MatchBox[] = []
      let nextGroup = 0
      const pages = targetPage
        ? [Math.min(Math.max(1, targetPage), pdf.numPages)]
        : Array.from({ length: pdf.numPages }, (_, index) => index + 1)
      try {
        for (const pageNumber of pages) {
          const pdfPage = await pdf.getPage(pageNumber)
          if (requestId !== searchRequest.current) return
          const viewport = pdfPage.getViewport({ scale: 1 })
          const content = await pdfPage.getTextContent()
          if (requestId !== searchRequest.current) return
          const result = matchTextItems(
            pageNumber,
            viewport,
            content.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number; hasEOL?: boolean }>,
            query,
            nextGroup,
          )
          found.push(...result.boxes)
          nextGroup += result.groupCount
          // Bound work for unusually repetitive or very long text layers.
          if (found.length > 800) break
        }
        if (requestId !== searchRequest.current) return
        setMatches(found)
        setMatchIndex(0)
        const groups = [...new Set(found.map((match) => match.group))]
        if (found.length) {
          const first = found.find((match) => match.group === groups[0])!
          scrollToPage(first.page)
          if (announce) {
            toast.info(`${groups.length} matches found`, `First match on page ${first.page}.`)
          }
        } else if (announce) {
          toast.info('No matches', `“${query}” does not appear in the document text layer.`)
        } else {
          toast.warning('Text highlight unavailable', 'The page opened, but this quote was not found in the PDF text layer.')
        }
      } catch (err) {
        if (requestId === searchRequest.current) {
          toast.error('Search failed', err instanceof Error ? err.message : 'Unknown error')
        }
      } finally {
        if (requestId === searchRequest.current) setSearching(false)
      }
    },
    [pdf, scrollToPage],
  )

  // The citation quote is controlled as a prop as well as exposed imperatively:
  // this lets a mobile tab mount the viewer first, then highlight after PDF.js loads.
  useEffect(() => {
    if (!pdf) return
    if (!quote) {
      if (lastCitationQuote.current) {
        searchRequest.current += 1
        lastSearchTerm.current = ''
        setMatches([])
        setMatchIndex(0)
        setSearching(false)
      }
      lastCitationQuote.current = null
      return
    }
    lastCitationQuote.current = quote
    if (!page) return
    setSearchTerm(quote)
    void runSearch(quote, page, false)
  }, [pdf, page, quote, runSearch])

  const stepMatch = useCallback(
    (direction: 1 | -1) => {
      const groups = [...new Set(matches.map((match) => match.group))]
      if (!groups.length) return
      const next = (matchIndex + direction + groups.length) % groups.length
      setMatchIndex(next)
      const selected = matches.find((match) => match.group === groups[next])
      if (selected) scrollToPage(selected.page)
    },
    [matches, matchIndex, scrollToPage],
  )

  const clearSearch = useCallback(() => {
    searchRequest.current += 1
    lastSearchTerm.current = ''
    setMatches([])
    setMatchIndex(0)
    setSearchTerm('')
    setSearching(false)
    setSearchOpen(false)
  }, [])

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
      highlightCitation: (targetPage: number, quote: string) => {
        setSearchTerm(quote)
        void runSearch(quote, targetPage, false)
      },
      clearSearch,
    }),
    [scrollToPage, fitWidth, fitPage, zoomBy, runSearch, clearSearch],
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
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      setSearchOpen(true)
      window.setTimeout(() => searchRef.current?.focus(), 30)
      return
    }
    const target = event.target as HTMLElement | null
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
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
  }

  const matchGroups = useMemo(() => [...new Set(matches.map((match) => match.group))], [matches])
  const activeGroup = matchGroups[matchIndex] ?? null
  const activeMatchPage = matches.find((match) => match.group === activeGroup)?.page
  const highlightFor = (pageNumber: number) => matches.filter((match) => match.page === pageNumber)
  const matchCount = matchGroups.length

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
                const query = normaliseSearchText(searchTerm.trim()).text
                if (!query) {
                  clearSearch()
                } else if (matches.length && query === lastSearchTerm.current) {
                  stepMatch(e.shiftKey ? -1 : 1)
                } else {
                  void runSearch(searchTerm)
                }
              }
              if (e.key === 'Escape') setSearchOpen(false)
            }}
            placeholder="Find in document…"
            className="min-w-0 flex-1 bg-transparent text-[12px] text-ink-0 placeholder:text-ink-4 focus:outline-none"
            aria-label="Search in document"
          />
          <span aria-live="polite" aria-atomic="true" className="whitespace-nowrap font-mono text-[10px] text-ink-4">
            {searching ? 'scanning…' : matchCount ? `${matchIndex + 1}/${matchCount} · p.${activeMatchPage}` : lastSearchTerm.current ? '0/0' : '—'}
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
            onClick={clearSearch}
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
                activeGroup={activeGroup}
                containerWidth={containerWidth}
                containerHeight={containerHeight}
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
            {matchCount ? `${matchCount} text matches` : `page ${currentPage} of ${pdf?.numPages ?? '—'}`}
          </span>
        </div>
      )}
    </div>
  )
})
