import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  FileWarning,
  Layers,
  ScanLine,
  UploadCloud,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { cn } from '../../lib/cn'
import { useApp } from '../../store/app'
import { toast } from '../../store/toasts'
import { Button } from '../ui/Button'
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

export function UploadStage() {
  const status = useApp((s) => s.status)
  const upload = useApp((s) => s.upload)
  const uploadProgress = useApp((s) => s.uploadProgress)
  const processingStage = useApp((s) => s.processingStage)
  const ingestLog = useApp((s) => s.ingestLog)
  const bootError = useApp((s) => s.bootError)
  const capabilities = useApp((s) => s.capabilities)
  const init = useApp((s) => s.init)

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
          <p className="label-mono">Step 01 — Load a document</p>
          <h1 className="mt-2 font-display text-[30px] leading-[1.05] tracking-[-0.02em] text-ink-0 sm:text-[38px]">
            Drop a PDF to begin.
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
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="relative p-5 sm:p-7"
              >
                <IngestProgress
                  status={status}
                  progress={uploadProgress}
                  stage={processingStage}
                  log={ingestLog}
                  fileName={selected?.name}
                />
              </motion.div>
            ) : (
              <motion.div
                key="idle"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="relative flex flex-col items-center px-5 py-12 text-center sm:py-16"
              >
                <motion.div
                  animate={dragging ? { scale: 1.06, rotate: -3 } : { scale: 1, rotate: 0 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 22 }}
                  className={cn(
                    'flex h-14 w-14 items-center justify-center rounded-xl border shadow-raise',
                    dragging ? 'border-signal-400 bg-white text-signal-600' : 'border-rule-2 bg-paper-1 text-ink-2',
                  )}
                >
                  {dragging ? <Layers size={22} /> : <UploadCloud size={22} />}
                </motion.div>
                <p className="mt-4 text-[15px] font-medium text-ink-0">
                  {dragging ? 'Release to index' : 'Drag a PDF here'}
                </p>
                <p className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-ink-3">
                  Text, tables, charts and diagrams are all read. Nothing leaves your machine except the
                  page images sent to the configured vision model.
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

        <AnimatePresence>
          {(localError || (status === 'error' && bootError)) && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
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
                  className="rounded p-1 text-rose-ink/60 hover:bg-white/60 hover:text-rose-ink"
                >
                  <X size={13} />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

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
    </div>
  )
}
