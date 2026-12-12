import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  FileWarning,
  ScanLine,
  UploadCloud,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '../../hooks/useMedia'
import { cn } from '../../lib/cn'
import { useApp } from '../../store/app'
import { toast } from '../../store/toasts'
import { Button } from '../ui/Button'
import { FeatureShowcase, FocusedWorkflowSteps } from './FeatureShowcase'
import { IngestProgress } from './IngestProgress'

const MAX_MB = 50
const SAMPLE_URL = '/samples/doculens-sample-northwind-report.pdf'

const ACCEPTED = '.pdf,application/pdf'

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

interface LocalError {
  title: string
  body: string
}

interface UploadStageProps {
  workflow?: 'compare' | 'extract'
  onOpenExtraction?: () => void
  onOpenComparison?: () => void
}

function UploadIllustration({ dragging, reducedMotion }: { dragging: boolean; reducedMotion: boolean }) {
  const cardMotion = reducedMotion
    ? { y: 0, rotateY: -4, rotateX: 1 }
    : { y: [0, -3, 0], rotateY: [-5, 0, -5], rotateX: [2, 0, 2] }
  const cardTransition = reducedMotion
    ? { duration: 0.01 }
    : { duration: 4.2, repeat: Infinity, ease: 'easeInOut' as const }

  return (
    <div className="relative mb-2 h-[76px] w-[90px]" aria-hidden="true" data-testid="upload-illustration">
      <motion.div
        animate={dragging ? { x: -10, y: 4, rotate: -15, rotateY: -14, z: -14 } : { x: -7, y: 2, rotate: -11, rotateY: -14, z: -14 }}
        transition={reducedMotion ? { duration: 0.01 } : { type: 'spring', stiffness: 260, damping: 22 }}
        className="absolute left-[19px] top-[13px] z-0 h-[48px] w-[39px] rounded-md border border-rule-2 bg-paper-2 shadow-raise"
        style={{ transformPerspective: 440, transformStyle: 'preserve-3d' }}
      />
      <motion.div
        animate={dragging ? { x: 5, y: 3, rotate: 11, rotateY: 12, z: -8 } : { x: 4, y: 1, rotate: 8, rotateY: 12, z: -8 }}
        transition={reducedMotion ? { duration: 0.01 } : { type: 'spring', stiffness: 260, damping: 22 }}
        className="absolute left-[34px] top-[9px] z-0 h-[50px] w-[38px] rounded-md border border-rule-2 bg-paper-1 shadow-raise"
        style={{ transformPerspective: 440, transformStyle: 'preserve-3d' }}
      />
      <motion.div
        initial={false}
        animate={dragging ? { y: -2, rotateY: 0, rotateX: 0, rotateZ: 0, scale: 1.04 } : { ...cardMotion, rotateZ: 1.5, scale: 1 }}
        whileHover={reducedMotion || dragging ? undefined : { y: -4, rotateY: 2, rotateZ: 0, scale: 1.04 }}
        transition={dragging ? (reducedMotion ? { duration: 0.01 } : { type: 'spring', stiffness: 320, damping: 22 }) : cardTransition}
        style={{ transformPerspective: 560, transformStyle: 'preserve-3d' }}
        className="absolute left-[22px] top-0 z-10 flex h-[62px] w-[47px] flex-col rounded-lg border border-rule-2 bg-paper-0 p-1.5 shadow-lift"
        data-testid="upload-document-card"
      >
        <span className="flex h-5 w-5 items-center justify-center rounded bg-signal-50 text-signal-600">
          <FileText size={12} strokeWidth={1.8} />
        </span>
        <span className="mt-1.5 block h-1 w-7 rounded-full bg-ink-4/30" />
        <span className="mt-1 block h-1 w-5 rounded-full bg-ink-4/20" />
        <span className="mt-1.5 block h-1 w-4 rounded-full bg-diagram-500/55" />
      </motion.div>
      <motion.span
        animate={dragging ? { y: 0, scale: 1.04 } : reducedMotion ? { y: 0, scale: 1 } : { y: [0, -2, 0], scale: 1 }}
        transition={reducedMotion ? { duration: 0.01 } : { duration: 3.2, repeat: Infinity, ease: 'easeInOut', delay: 0.2 }}
        className="absolute bottom-0 right-0 z-20 inline-flex items-center gap-1 rounded-full border border-signal-200 bg-paper-0 px-2 py-1 font-mono text-[8px] uppercase tracking-[0.1em] text-signal-700 shadow-raise"
      >
        <UploadCloud size={10} /> PDF
      </motion.span>
    </div>
  )
}

export function UploadStage({ workflow, onOpenExtraction, onOpenComparison }: UploadStageProps = {}) {
  const status = useApp((s) => s.status)
  const upload = useApp((s) => s.upload)
  const uploadProgress = useApp((s) => s.uploadProgress)
  const processingStage = useApp((s) => s.processingStage)
  const ingestLog = useApp((s) => s.ingestLog)
  const bootError = useApp((s) => s.bootError)
  const capabilities = useApp((s) => s.capabilities)
  const init = useApp((s) => s.init)
  const reducedMotion = useReducedMotion()

  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [localError, setLocalError] = useState<LocalError | null>(null)
  const [selected, setSelected] = useState<File | null>(null)
  const dragDepth = useRef(0)

  const busy = status === 'uploading' || status === 'processing'

  const validate = (file: File): LocalError | null => {
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      return {
        title: 'That is not a PDF',
        body: `${file.name} is ${file.type || 'an unknown type'}. DocuLens only indexes PDF documents.`,
      }
    }
    if (file.size === 0) return { title: 'Empty file', body: 'That file contains no data.' }
    if (file.size > MAX_MB * 1024 * 1024) {
      return {
        title: 'File too large',
        body: `${formatBytes(file.size)} exceeds the ${MAX_MB} MB upload limit. Split the document first.`,
      }
    }
    return null
  }

  const handleFile = useCallback(
    (file: File) => {
      const problem = validate(file)
      if (problem) {
        setLocalError(problem)
        setSelected(null)
        return
      }
      setLocalError(null)
      setSelected(file)
      void upload(file)
    },
    [upload],
  )

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (busy) return
    const file = event.dataTransfer.files?.[0]
    if (file) handleFile(file)
  }

  const loadSample = useCallback(async () => {
    try {
      const res = await fetch(SAMPLE_URL)
      if (!res.ok) throw new Error(`Sample unavailable (${res.status})`)
      const blob = await res.blob()
      handleFile(new File([blob], 'doculens-sample-northwind-report.pdf', { type: 'application/pdf' }))
    } catch (error) {
      toast.error('Sample unavailable', error instanceof Error ? error.message : 'Try your own PDF.')
    }
  }, [handleFile])

  useEffect(() => {
    if (status === 'ready') setSelected(null)
  }, [status])

  return (
    <div className="relative mx-auto flex w-full max-w-[880px] flex-col px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="label-mono">{workflow ? 'Step 01 — Primary document' : 'Step 01 — Load a document'}</p>
          <h1 className="mt-2 font-display text-[30px] leading-[1.05] tracking-[-0.02em] text-ink-0 sm:text-[38px]">
            {workflow === 'compare' ? 'Choose the primary PDF.' : workflow === 'extract' ? 'Choose a PDF to inspect.' : 'Drop a PDF to begin.'}
          </h1>
        </div>
        <div className="hidden items-center gap-1.5 sm:flex">
          <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-4">limit</span>
          <span className="rounded border border-rule-2 bg-paper-0 px-1.5 py-0.5 font-mono text-[10.5px] text-ink-2">
            {MAX_MB} MB
          </span>
        </div>
      </div>

      <div className="mt-6">
        <div
          onDragEnter={(e) => {
            e.preventDefault()
            dragDepth.current += 1
            if (!busy) setDragging(true)
          }}
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={(e) => {
            e.preventDefault()
            dragDepth.current = Math.max(0, dragDepth.current - 1)
            if (dragDepth.current === 0) setDragging(false)
          }}
          onDrop={onDrop}
          data-testid="upload-dropzone"
          className={cn(
            'relative overflow-hidden rounded-xl border-2 border-dashed transition-all duration-200',
            dragging
              ? 'border-signal-500 bg-signal-50/70 shadow-lift'
              : 'border-rule-2 bg-paper-0 hover:border-ink-4/60',
            busy && 'pointer-events-none',
          )}
        >
          <div className="pointer-events-none absolute inset-0 bg-dots opacity-[0.55]" aria-hidden />
          <AnimatePresence mode="wait">
            {busy ? (
              <motion.div
                key="busy"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reducedMotion ? 0.01 : 0.18 }}
                className="relative p-5 sm:p-7"
              >
                <IngestProgress
                  status={status}
                  progress={uploadProgress}
                  stage={processingStage}
                  log={ingestLog}
                  fileName={selected?.name}
                  reducedMotion={reducedMotion}
                />
              </motion.div>
            ) : (
              <motion.div
                key="idle"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reducedMotion ? 0.01 : 0.18 }}
                className="relative flex flex-col items-center px-5 py-8 text-center sm:py-10"
              >
                <UploadIllustration dragging={dragging} reducedMotion={reducedMotion} />
                <p className="mt-1 text-[15px] font-medium text-ink-0">
                  {dragging ? 'Release to index' : 'Drag a PDF here'}
                </p>
                <p className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-ink-3">
                  {workflow === 'compare'
                    ? 'This becomes the primary index. Next, choose one comparison PDF; the main document and its index stay unchanged.'
                    : workflow === 'extract'
                      ? 'Load the source PDF, then choose fields, review page-cited facts, and export only the rows you approve.'
                      : 'Text and tables are indexed on the DocuLens server; if vision is enabled, rendered visual pages are sent to the configured provider for chart and diagram descriptions.'}
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  <Button variant="primary" onClick={() => inputRef.current?.click()} leading={<UploadCloud size={14} />}>
                    Choose PDF
                  </Button>
                  <Button variant="secondary" onClick={loadSample} leading={<FileText size={14} />}>
                    Use the sample report
                  </Button>
                </div>
                <p className="mt-4 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-ink-4">
                  <ScanLine size={11} /> pdf · {MAX_MB} mb · single document per session
                </p>
              </motion.div>
            )}
          </AnimatePresence>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) handleFile(file)
              e.target.value = ''
            }}
          />
        </div>

        <AnimatePresence initial={!reducedMotion}>
          {(localError || (status === 'error' && bootError)) && (
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: reducedMotion ? 0.01 : 0.18 }}
              className="overflow-hidden"
            >
              <div className="mt-3 flex items-start gap-3 rounded-lg border border-rose-line bg-rose-soft p-3.5">
                <FileWarning size={16} className="mt-0.5 shrink-0 text-rose-ink" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-rose-ink">
                    {localError?.title ?? 'Processing failed'}
                  </p>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-rose-ink/85">
                    {localError?.body ?? bootError}
                  </p>
                  <div className="mt-2.5 flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => { setLocalError(null); inputRef.current?.click() }}>
                      Try another file
                    </Button>
                    {status === 'error' && (
                      <Button size="sm" variant="ghost" onClick={() => void init()} leading={<X size={12} />}>
                        Reconnect
                      </Button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLocalError(null)}
                  aria-label="Dismiss error"
                  className="rounded p-1 text-rose-ink/60 hover:bg-paper-0 hover:text-rose-ink"
                >
                  <X size={13} />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {!busy && workflow && <FocusedWorkflowSteps workflow={workflow} />}

      {!busy && !workflow && onOpenExtraction && onOpenComparison && (
        <FeatureShowcase
          answerConfigured={capabilities?.llm_answers ?? null}
          onStartAsk={() => inputRef.current?.click()}
          onOpenExtraction={onOpenExtraction}
          onOpenComparison={onOpenComparison}
        />
      )}

      {!busy && !workflow && (
        <>
          {/* What happens next — describes the real pipeline, no invented stats */}
          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            {[
              {
                step: '01',
                title: 'Text + tables',
                body: 'LlamaParse returns layout-aware Markdown per page.',
                on: capabilities?.llamaparse,
              },
              {
                step: '02',
                title: 'Visual pass',
                body: 'Visual pages are rendered and described by Gemini.',
                on: capabilities?.vision,
              },
              {
                step: '03',
                title: 'Hybrid index',
                body: 'FAISS + BM25 over 1200/400 chunks, k = 6.',
                on: true,
              },
            ].map((item) => (
              <div key={item.step} className="rounded-lg border border-rule-1 bg-paper-0 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[9.5px] tracking-[0.14em] text-ink-4">{item.step}</span>
                  {item.on ? (
                    <CheckCircle2 size={12} className="text-diagram-500" />
                  ) : (
                    <span className="rounded bg-amber-soft px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.08em] text-amber-ink">
                      fallback
                    </span>
                  )}
                </div>
                <p className="mt-2 text-[12.5px] font-medium text-ink-0">{item.title}</p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-3">{item.body}</p>
              </div>
            ))}
          </div>

          <p className="mt-6 flex items-center justify-center gap-1.5 text-[11.5px] text-ink-4">
            Already have an index? <ArrowRight size={11} /> DocuLens restores the last document automatically.
          </p>
        </>
      )}
    </div>
  )
}
