import {
  ArrowRight,
  FileSpreadsheet,
  GitCompareArrows,
  MessageSquareText,
  TableProperties,
} from 'lucide-react'
import { motion } from 'framer-motion'
import { useReducedMotion } from '../../hooks/useMedia'

export function FeatureShowcase({
  answerConfigured,
  onStartAsk,
  onOpenExtraction,
  onOpenComparison,
}: {
  answerConfigured: boolean | null
  onStartAsk: () => void
  onOpenExtraction: () => void
  onOpenComparison: () => void
}) {
  const reducedMotion = useReducedMotion()

  return (
    <section className="mt-7" aria-labelledby="feature-showcase-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="label-mono">Choose a workflow</p>
          <h2 id="feature-showcase-title" className="mt-1 text-[18px] font-semibold tracking-[-0.025em] text-ink-0">
            Three tools. One indexed document.
          </h2>
        </div>
        <p className="text-[10.5px] text-ink-4">Ask and Extract reuse one PDF; Compare adds a second version.</p>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <motion.button
          type="button"
          onClick={onStartAsk}
          aria-label="Start Ask by choosing a PDF"
          initial={reducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={reducedMotion ? undefined : { y: -2 }}
          whileTap={reducedMotion ? undefined : { scale: 0.995 }}
          transition={{ duration: 0.2 }}
          className="group flex min-w-0 flex-col rounded-xl border border-rule-1 bg-paper-0 p-3.5 text-left shadow-raise transition-colors hover:border-signal-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-400 sm:p-4"
        >
          <div className="flex items-center justify-between">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-signal-50 text-signal-600">
              <MessageSquareText size={15} />
            </span>
            <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-ink-4">01 · Ask</span>
          </div>
          <div className="mt-3 rounded-lg border border-rule-1 bg-paper-1 p-2.5" aria-hidden="true">
            <p className="font-mono text-[8px] uppercase tracking-[0.1em] text-ink-4">Question · sample</p>
            <p className="mt-1 rounded-md border border-rule-1 bg-paper-0 px-2 py-1.5 text-[10.5px] text-ink-2">
              What were unit costs?
            </p>
            <div className="mt-1.5 border-l-2 border-signal-400 pl-2">
              <p className="text-[10.5px] font-medium text-ink-0">31.4 euros per MWh</p>
              <p className="mt-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-signal-700">Source S1 · page 02</p>
            </div>
          </div>
          <div className="mt-3 flex-1">
            <h3 className="text-[13px] font-semibold text-ink-0">Ask a question</h3>
            <p className="mt-1 text-[10.5px] leading-relaxed text-ink-3">
              Natural-language Q&amp;A with citations you can open in the PDF.
            </p>
          </div>
          <span className="mt-3 flex items-center justify-between border-t border-rule-1 pt-2.5 text-[10.5px] font-medium text-signal-700">
            Load a PDF to ask
            <ArrowRight size={12} className="transition-transform group-hover:translate-x-0.5" />
          </span>
        </motion.button>

        <motion.button
          type="button"
          onClick={onOpenExtraction}
          aria-label="Start field extraction"
          initial={reducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={reducedMotion ? undefined : { y: -2 }}
          whileTap={reducedMotion ? undefined : { scale: 0.995 }}
          transition={{ duration: 0.2, delay: reducedMotion ? 0 : 0.04 }}
          className="group flex min-w-0 flex-col rounded-xl border border-rule-1 bg-paper-0 p-3.5 text-left shadow-raise transition-colors hover:border-diagram-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-400 sm:p-4"
        >
          <div className="flex items-center justify-between">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-diagram-50 text-diagram-600">
              <TableProperties size={15} />
            </span>
            <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-ink-4">02 · Extract</span>
          </div>
          <div className="mt-3 overflow-hidden rounded-lg border border-rule-1 bg-paper-1" aria-hidden="true">
            <div className="grid grid-cols-[1fr_auto_auto] gap-2 border-b border-rule-1 px-2 py-1.5 font-mono text-[7.5px] uppercase tracking-[0.08em] text-ink-4">
              <span>Field</span><span>Value</span><span>Page</span>
            </div>
            <div className="grid grid-cols-[1fr_auto_auto] items-center gap-2 px-2 py-2 text-[9px] text-ink-1">
              <span>Unit cost / MWh</span><span className="font-semibold">31.4</span><span className="font-mono text-signal-700">02</span>
            </div>
            <div className="flex items-center gap-1.5 border-t border-rule-1 bg-paper-0 px-2 py-1.5 font-mono text-[8px] uppercase tracking-[0.08em] text-diagram-600">
              <FileSpreadsheet size={10} /> Review rows · export CSV
            </div>
          </div>
          <div className="mt-3 flex-1">
            <h3 className="text-[13px] font-semibold text-ink-0">Extract fields</h3>
            <p className="mt-1 text-[10.5px] leading-relaxed text-ink-3">
              Choose fields, review each quote and page, then export approved rows.
            </p>
          </div>
          <span className="mt-3 flex items-center justify-between border-t border-rule-1 pt-2.5 text-[10.5px] font-medium text-diagram-600">
            Choose fields to extract
            <ArrowRight size={12} className="transition-transform group-hover:translate-x-0.5" />
          </span>
        </motion.button>

        <motion.button
          type="button"
          onClick={onOpenComparison}
          aria-label="Start comparing PDF versions"
          initial={reducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={reducedMotion ? undefined : { y: -2 }}
          whileTap={reducedMotion ? undefined : { scale: 0.995 }}
          transition={{ duration: 0.2, delay: reducedMotion ? 0 : 0.08 }}
          className="group flex min-w-0 flex-col rounded-xl border border-rule-1 bg-paper-0 p-3.5 text-left shadow-raise transition-colors hover:border-violet-ink/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-400 sm:p-4"
        >
          <div className="flex items-center justify-between">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-soft text-violet-ink">
              <GitCompareArrows size={15} />
            </span>
            <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-ink-4">03 · Compare</span>
          </div>
          <div className="mt-3 rounded-lg border border-rule-1 bg-paper-1 p-2.5" aria-hidden="true">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded border border-rule-1 bg-paper-0 px-2 py-1.5">
                <p className="font-mono text-[7.5px] uppercase tracking-[0.1em] text-ink-4">Version A</p>
                <span className="mt-1 block h-1 w-4/5 rounded-full bg-ink-4/30" />
                <span className="mt-1 block h-1 w-3/5 rounded-full bg-ink-4/20" />
              </div>
              <div className="rounded border border-rule-1 bg-paper-0 px-2 py-1.5">
                <p className="font-mono text-[7.5px] uppercase tracking-[0.1em] text-ink-4">Version B</p>
                <span className="mt-1 block h-1 w-3/4 rounded-full bg-diagram-500/50" />
                <span className="mt-1 block h-1 w-2/5 rounded-full bg-rose-ink/40" />
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1 font-mono text-[7.5px] uppercase tracking-[0.06em]">
              <span className="rounded bg-diagram-50 px-1.5 py-1 text-diagram-600">Added</span>
              <span className="rounded bg-amber-soft px-1.5 py-1 text-amber-ink">Changed</span>
              <span className="rounded bg-rose-soft px-1.5 py-1 text-rose-ink">Removed</span>
              <span className="ml-auto self-center text-ink-4">page-linked</span>
            </div>
          </div>
          <div className="mt-3 flex-1">
            <h3 className="text-[13px] font-semibold text-ink-0">Compare versions</h3>
            <p className="mt-1 text-[10.5px] leading-relaxed text-ink-3">
              Local text-layer diff with page references; scanned image-only text is not OCRed.
            </p>
          </div>
          <span className="mt-3 flex items-center justify-between border-t border-rule-1 pt-2.5 text-[10.5px] font-medium text-violet-ink">
            Choose a second PDF
            <ArrowRight size={12} className="transition-transform group-hover:translate-x-0.5" />
          </span>
        </motion.button>
      </div>

      <div className="mt-3 rounded-lg border border-amber-line bg-amber-soft/70 px-3 py-2 text-[10.5px] leading-relaxed text-amber-ink">
        {answerConfigured === true
          ? 'Groq is configured for generated Ask answers and AI extraction. Verify every answer and candidate against its cited page before reuse.'
          : answerConfigured === false
            ? 'No GROQ_API_KEY: Ask still retrieves cited passages, but generated answers are unavailable. Extract falls back to a best-effort text scan; verify candidates before CSV export.'
            : 'Checking provider configuration… Ask and Extract use the same indexed PDF but return different outputs: cited answers versus reviewable fields.'}
      </div>
    </section>
  )
}

export function FocusedWorkflowSteps({ workflow }: { workflow: 'compare' | 'extract' }) {
  const reducedMotion = useReducedMotion()
  const steps = workflow === 'extract'
    ? [
        { title: 'Choose fields', body: 'Dates, names, metrics, or your own fields.' },
        { title: 'Review evidence', body: 'Check each value against its quote and page.' },
        { title: 'Export CSV', body: 'Download only the rows you approve.' },
      ]
    : [
        { title: 'Set the primary', body: 'This PDF remains the indexed document.' },
        { title: 'Add a version', body: 'Choose one PDF to compare against it.' },
        { title: 'Review changes', body: 'Inspect additions, removals, and edits by page.' },
      ]

  return (
    <section className="mt-7 rounded-xl border border-rule-1 bg-paper-0 p-3.5 sm:p-4" aria-label={`${workflow} workflow steps`}>
      <div className="flex items-center justify-between gap-3">
        <p className="label-mono">{workflow === 'extract' ? 'Extraction path' : 'Comparison path'}</p>
        <span className="font-mono text-[8px] uppercase tracking-[0.12em] text-ink-4">Upload → review → verify</span>
      </div>
      <ol className="mt-3 grid gap-2 sm:grid-cols-3">
        {steps.map((step, index) => (
          <motion.li
            key={step.title}
            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reducedMotion ? 0.01 : 0.18, delay: reducedMotion ? 0 : index * 0.04 }}
            className="flex min-w-0 items-start gap-2.5 rounded-lg bg-paper-1 px-2.5 py-2.5"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-rule-2 bg-paper-0 font-mono text-[9px] text-signal-700">
              0{index + 1}
            </span>
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold text-ink-0">{step.title}</span>
              <span className="mt-0.5 block text-[10px] leading-relaxed text-ink-3">{step.body}</span>
            </span>
          </motion.li>
        ))}
      </ol>
    </section>
  )
}
