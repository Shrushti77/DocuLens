import { motion } from 'framer-motion'
import { Check, Loader2 } from 'lucide-react'
import { cn } from '../../lib/cn'
import type { AppStatus } from '../../store/app'

interface IngestProgressProps {
  status: AppStatus
  progress: number
  stage: string
  log: string[]
  fileName?: string
  reducedMotion?: boolean
}

const STEPS = [
  { id: 'upload', label: 'Upload', hint: 'Transferring to the server' },
  { id: 'parse', label: 'Parse', hint: 'Text and tables → Markdown' },
  { id: 'vision', label: 'Vision', hint: 'Page renders → descriptions' },
  { id: 'index', label: 'Index', hint: 'Chunk → embed → FAISS + BM25' },
]

/**
 * Upload progress is real (XHR bytes). Everything after that is genuinely
 * indeterminate — the vision pass takes as long as the provider takes — so we
 * say so instead of drawing a fake percentage.
 */
export function IngestProgress({ status, progress, stage, log, fileName, reducedMotion = false }: IngestProgressProps) {
  const uploading = status === 'uploading'
  const activeStep = uploading ? 0 : stage.toLowerCase().includes('vision') ? 2 : stage.toLowerCase().includes('chunk') || stage.toLowerCase().includes('embed') ? 3 : 1

  return (
    <div>
      <div className="flex items-center gap-2.5">
        <span className="relative flex h-7 w-7 items-center justify-center">
          <span className="absolute inset-0 animate-pulse-ring rounded-full bg-signal-200" />
          <Loader2 size={15} className="relative animate-spin text-signal-600" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-medium text-ink-0">
            {stage || (uploading ? 'Uploading document' : 'Processing document')}
          </p>
          <p className="truncate font-mono text-[10.5px] text-ink-4">
            {fileName ?? 'your document'} · {uploading ? `${progress}% transferred` : 'indeterminate from here'}
          </p>
        </div>
      </div>

      {/* upload bar = real bytes; after that, an indeterminate sweep */}
      <div className="relative mt-4 h-1.5 overflow-hidden rounded-full bg-paper-3">
        {uploading ? (
          <motion.div
            className="h-full rounded-full bg-signal-500"
            animate={{ width: `${Math.max(3, progress)}%` }}
            transition={{ duration: reducedMotion ? 0 : 0.25 }}
          />
        ) : (
          <motion.div
            className="h-full w-1/3 rounded-full bg-gradient-to-r from-signal-500 via-diagram-500 to-signal-500"
            animate={reducedMotion ? { x: '0%' } : { x: ['-100%', '300%'] }}
            transition={reducedMotion ? { duration: 0.01 } : { duration: 1.9, repeat: Infinity, ease: 'easeInOut' }}
          />
        )}
      </div>

      <ol className="mt-5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {STEPS.map((step, index) => {
          const done = index < activeStep
          const active = index === activeStep
          return (
            <li
              key={step.id}
              className={cn(
                'rounded-lg border px-2.5 py-2 transition-colors',
                done && 'border-diagram-100 bg-diagram-50',
                active && 'border-signal-200 bg-signal-50',
                !done && !active && 'border-rule-1 bg-paper-1',
              )}
            >
              <div className="flex items-center gap-1.5">
                {done ? (
                  <Check size={11} className="text-diagram-600" />
                ) : active ? (
                  <Loader2 size={11} className="animate-spin text-signal-600" />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-ink-4" />
                )}
                <span
                  className={cn(
                    'font-mono text-[9.5px] uppercase tracking-[0.1em]',
                    done ? 'text-diagram-600' : active ? 'text-signal-700' : 'text-ink-4',
                  )}
                >
                  {step.label}
                </span>
              </div>
              <p className="mt-1 text-[10.5px] leading-tight text-ink-3">{step.hint}</p>
            </li>
          )
        })}
      </ol>

      {log.length > 0 && (
        <div className="mt-4 max-h-24 overflow-y-auto rounded-md border border-rule-1 bg-paper-1 p-2 font-mono text-[10px] leading-relaxed text-ink-3">
          {log.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      )}

      <p className="mt-4 text-[11px] leading-relaxed text-ink-4">
        A vision pass runs one request per visual page with a short spacing delay to respect provider
        rate limits — longer documents legitimately take a few minutes.
      </p>
    </div>
  )
}
