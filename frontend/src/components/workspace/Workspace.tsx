import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowLeft,
  Download,
  FileUp,
  Info,
  MessageSquare,
  PanelRight,
  RotateCcw,
  Rows3,
  Search,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ResizeHandle, useResizable } from '../../hooks/useResizable'
import { useHotkeys } from '../../hooks/useKeyboard'
import { useIsDesktop } from '../../hooks/useMedia'
import { cn } from '../../lib/cn'
import { useApp } from '../../store/app'
import { toast } from '../../store/toasts'
import { LogoLockup } from '../brand/Logo'
import { ChatPanel } from '../chat/ChatPanel'
import { StatusBar } from '../hud/StatusBar'
import { Button, Kbd } from '../ui/Button'
import { Sheet } from '../ui/Sheet'
import { Tooltip } from '../ui/Tooltip'
import { ExportDialog } from './ExportDialog'
import { PdfViewer, type PdfViewerHandle } from './PdfViewer'
import { SourcesPanel } from './SourcesPanel'
import { UploadStage } from './UploadStage'

type MobileTab = 'document' | 'assistant' | 'inspector'

function ResetConfirm({
  open,
  onClose,
  onConfirm,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  useEffect(() => {
    if (!open) return
    const handler = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[116] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Confirm reset">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-ink-0/35 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.18 }}
            className="relative w-full max-w-sm overflow-hidden rounded-xl border border-rule-2 bg-paper-0 shadow-float"
          >
            <div className="px-4 pb-1 pt-4">
              <h2 className="text-[14px] font-semibold text-ink-0">Clear this workspace?</h2>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-2">
                This deletes the FAISS index, the stored copy of the PDF and the entire conversation
                from the server. It cannot be undone.
              </p>
            </div>
            <div className="mt-3 flex justify-end gap-2 border-t border-rule-1 bg-paper-1 px-4 py-3">
              <Button variant="ghost" onClick={onClose}>
                Keep working
              </Button>
              <Button variant="danger" onClick={onConfirm} leading={<RotateCcw size={12} />}>
                Reset session
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}

function DocumentDialog({ open, onClose, fileName }: { open: boolean; onClose: () => void; fileName: string }) {
  return (
    <Sheet open={open} onClose={onClose} title="Replace document" subtitle="The current index and conversation will be cleared.">
      <div className="p-4">
        <p className="rounded-lg border border-rule-1 bg-paper-0 p-3 text-[12px] leading-relaxed text-ink-2">
          Uploading a new PDF replaces <span className="font-mono text-ink-0">{fileName}</span>. DocuLens keeps a
          single document per session — that is a property of the backend, not a UI limitation.
        </p>
        <Button
          className="mt-3 w-full"
          variant="primary"
          leading={<FileUp size={13} />}
          onClick={async () => {
            await useApp.getState().reset()
            onClose()
          }}
        >
          Clear and choose a new PDF
        </Button>
      </div>
    </Sheet>
  )
}

export function Workspace({
  onHome,
  onOpenPalette,
  onOpenExport,
  exportOpen,
  setExportOpen,
}: {
  onHome: () => void
  onOpenPalette: () => void
  onOpenExport: () => void
  exportOpen: boolean
  setExportOpen: (open: boolean) => void
}) {
  const status = useApp((s) => s.status)
  const documentInfo = useApp((s) => s.document)
  const capabilities = useApp((s) => s.capabilities)
  const reset = useApp((s) => s.reset)
  const processingStage = useApp((s) => s.processingStage)
  const sourcePage = useApp((s) => s.sourcePage)
  const setSourcePage = useApp((s) => s.setSourcePage)

  const isDesktop = useIsDesktop()
  const viewerRef = useRef<PdfViewerHandle>(null)

  const chatPane = useResizable({ storageKey: 'doculens.chat.width', initial: 408, min: 320, max: 640, edge: 'left' })
  const sourcesPane = useResizable({ storageKey: 'doculens.sources.width', initial: 300, min: 240, max: 460, edge: 'left' })

  const [sourcesOpen, setSourcesOpen] = useState(true)
  const [focusMode, setFocusMode] = useState(false)
  const [mobileTab, setMobileTab] = useState<MobileTab>('assistant')
  const [resetOpen, setResetOpen] = useState(false)
  const [replaceOpen, setReplaceOpen] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)

  const hasDoc = Boolean(documentInfo) && status === 'ready'

  // The assistant marks a source page -> the viewer navigates there.
  useEffect(() => {
    if (!sourcePage) return
    viewerRef.current?.goToPage(sourcePage)
  }, [sourcePage])

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      toast.error('Fullscreen unavailable', 'Your browser blocked the fullscreen request.')
    }
  }, [])

  useHotkeys({
    f: () => setFocusMode((v) => !v),
    'shift+f': () => void toggleFullscreen(),
    'mod+\\': () => setSourcesOpen((v) => !v),
    'mod+e': () => onOpenExport(),
    e: () => onOpenExport(),
    '?': onOpenPalette,
  })

  const jumpToPage = useCallback(
    (page: number) => {
      setSourcePage(page)
      viewerRef.current?.goToPage(page)
      if (!isDesktop) setMobileTab('document')
    },
    [setSourcePage, isDesktop],
  )

  const busy = status === 'uploading' || status === 'processing'
  const showUpload = !hasDoc || busy

  const documentPane = useMemo(
    () =>
      hasDoc && documentInfo ? (
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex h-9 shrink-0 items-center gap-2 border-b border-rule-1 bg-paper-0 px-2.5">
            <Tooltip label="Back to overview" side="bottom">
              <button
                type="button"
                onClick={onHome}
                className="rounded p-1 text-ink-3 transition-colors hover:bg-ink-0/[0.05] hover:text-ink-0"
                aria-label="Back to overview page"
              >
                <ArrowLeft size={13} />
              </button>
            </Tooltip>
            <span className="truncate font-mono text-[10.5px] text-ink-3">{documentInfo.name}</span>
            <span className="ml-auto flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-4">
              <Rows3 size={10} /> {documentInfo.pages} pages
            </span>
          </div>
          <PdfViewer
            ref={viewerRef}
            source="/api/document"
            page={sourcePage}
            onPageChange={(p) => setCurrentPage(p)}
            onDocumentLoaded={(pages) => {
              if (documentInfo && pages !== documentInfo.pages) {
                toast.warning('Page count mismatch', `The PDF reports ${pages} pages, the index reports ${documentInfo.pages}.`)
              }
            }}
            className="min-h-0 flex-1"
          />
        </div>
      ) : null,
    [hasDoc, documentInfo, onHome, sourcePage],
  )

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-paper-1">
      <StatusBar
        status={status}
        document={documentInfo}
        capabilities={capabilities}
        progressText={processingStage}
        onOpenPalette={onOpenPalette}
        onOpenInspector={() => {
          if (isDesktop) setSourcesOpen((v) => !v)
          else setMobileTab('inspector')
        }}
        focusMode={focusMode}
        onToggleFocus={() => setFocusMode((v) => !v)}
        onFullscreen={() => void toggleFullscreen()}
        onToggleSources={() => setSourcesOpen((v) => !v)}
        sourcesVisible={sourcesOpen}
      />

      {/* workspace top bar */}
      {hasDoc && (
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-rule-1 bg-paper-1 px-3">
          <button type="button" onClick={onHome} className="shrink-0" aria-label="DocuLens home">
            <LogoLockup size={22} />
          </button>
          <span className="mx-1 hidden h-4 w-px bg-rule-1 sm:block" aria-hidden />
          <div className="hidden min-w-0 flex-col sm:flex">
            <span className="truncate text-[12.5px] font-medium leading-tight text-ink-0">
              {documentInfo?.name}
            </span>
            <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
              {documentInfo?.chunks} chunks · {documentInfo?.visual_pages.length} visual pages ·{' '}
              {documentInfo?.parser}
            </span>
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1">
            <Tooltip label="Command palette" shortcut="⌘K">
              <button
                type="button"
                onClick={onOpenPalette}
                className="rounded p-1.5 text-ink-3 transition-colors hover:bg-ink-0/[0.05] hover:text-ink-0 sm:hidden"
                aria-label="Open command palette"
              >
                <Search size={14} />
              </button>
            </Tooltip>
            <span className="hidden sm:block">
              <Button size="sm" variant="ghost" onClick={() => setReplaceOpen(true)} leading={<FileUp size={13} />}>
                Replace
              </Button>
            </span>
            <span className="hidden md:block">
              <Button size="sm" variant="ghost" onClick={onOpenExport} leading={<Download size={13} />}>
                Export
              </Button>
            </span>
            <span className="hidden sm:block">
              <Button size="sm" variant="ghost" onClick={() => setResetOpen(true)} leading={<RotateCcw size={13} />}>
                Reset
              </Button>
            </span>
            <div className="ml-0.5 hidden items-center gap-1 xl:flex">
              <Kbd>⌘K</Kbd>
            </div>
          </div>
        </header>
      )}

      {/* body */}
      <div className="relative flex min-h-0 flex-1">
        {showUpload ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <UploadStage />
          </div>
        ) : isDesktop ? (
          <div className={cn('flex min-h-0 flex-1', focusMode && 'mx-auto max-w-[1080px] border-x border-rule-1')}>
            {/* PDF */}
            <section className="flex min-w-0 flex-1 flex-col" aria-label="Document viewer">
              {documentPane}
            </section>

            {!focusMode && (
              <>
                <ResizeHandle
                  onPointerDown={chatPane.onPointerDown}
                  onNudge={(d) => chatPane.setWidth(chatPane.width + d * 16)}
                  label="Resize assistant panel"
                />
                <section
                  className="flex min-h-0 shrink-0 flex-col border-rule-1 bg-paper-0"
                  style={{ width: chatPane.width }}
                  aria-label="Research assistant"
                >
                  <ChatPanel document={documentInfo} />
                </section>
              </>
            )}

            {sourcesOpen && !focusMode && documentInfo && (
              <>
                <ResizeHandle
                  onPointerDown={sourcesPane.onPointerDown}
                  onNudge={(d) => sourcesPane.setWidth(sourcesPane.width + d * 16)}
                  label="Resize inspector panel"
                />
                <div className="flex min-h-0 shrink-0" style={{ width: sourcesPane.width }}>
                  <SourcesPanel
                    document={documentInfo}
                    capabilities={capabilities}
                    currentPage={currentPage}
                    onJump={jumpToPage}
                    onClose={() => setSourcesOpen(false)}
                    className="w-full"
                  />
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col">
            <div className="min-h-0 min-w-0 flex-1">
              {mobileTab === 'document' && documentPane}
              {mobileTab === 'assistant' && (
                <div className="h-full">
                  <ChatPanel document={documentInfo} />
                </div>
              )}
              {mobileTab === 'inspector' && documentInfo && (
                <div className="h-full overflow-y-auto">
                  <SourcesPanel
                    document={documentInfo}
                    capabilities={capabilities}
                    currentPage={currentPage}
                    onJump={jumpToPage}
                    className="min-h-full border-l-0"
                  />
                </div>
              )}
            </div>
            <nav
              className="grid h-14 shrink-0 grid-cols-3 border-t border-rule-1 bg-paper-0 pb-[env(safe-area-inset-bottom)]"
              aria-label="Workspace sections"
            >
              {[
                { id: 'document' as MobileTab, label: 'Document', icon: Rows3 },
                { id: 'assistant' as MobileTab, label: 'Assistant', icon: MessageSquare },
                { id: 'inspector' as MobileTab, label: 'Inspector', icon: PanelRight },
              ].map((tab) => {
                const Icon = tab.icon
                const active = mobileTab === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setMobileTab(tab.id)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'relative flex flex-col items-center justify-center gap-1 text-[10.5px] font-medium transition-colors',
                      active ? 'text-signal-700' : 'text-ink-3',
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="mobile-tab"
                        className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-signal-500"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      />
                    )}
                    <Icon size={16} />
                    {tab.label}
                  </button>
                )
              })}
            </nav>
          </div>
        )}

        {/* focus-mode exit */}
        <AnimatePresence>
          {focusMode && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              onClick={() => setFocusMode(false)}
              className="absolute bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-rule-2 bg-paper-0/95 px-3.5 py-2 text-[11.5px] font-medium text-ink-1 shadow-float backdrop-blur"
            >
              <Info size={12} className="text-signal-600" />
              Focus reading — assistant hidden
              <span className="flex items-center gap-1 text-ink-3">
                <Kbd>F</Kbd> exit
              </span>
              <X size={12} className="text-ink-3" />
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      <ResetConfirm
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={() => {
          setResetOpen(false)
          void reset()
        }}
      />
      <DocumentDialog open={replaceOpen} onClose={() => setReplaceOpen(false)} fileName={documentInfo?.name ?? 'the current document'} />
      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} document={documentInfo} />
    </div>
  )
}
