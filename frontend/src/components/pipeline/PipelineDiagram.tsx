/**
 * Scroll-triggered, genuinely interactive diagram of the DocuLens pipeline.
 *
 * Each stage reflects the real backend configuration (values are passed in from
 * `/check-session` capabilities), and shows whether the corresponding service is
 * configured. Nothing here is animated decoration without meaning: the flowing
 * connector represents a document travelling the same path the backend takes.
 */

import { motion, useInView, useScroll, useTransform } from 'framer-motion'
import {
  Boxes,
  BrainCircuit,
  Database,
  Eye,
  FileText,
  Layers,
  ScanText,
  Search,
  Waypoints,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { cn } from '../../lib/cn'
import type { Capabilities } from '../../lib/types'
import { useReducedMotion } from '../../hooks/useMedia'

export type StageId = 'parse' | 'vision' | 'chunk' | 'embed' | 'hybrid' | 'answer'

interface Stage {
  id: StageId
  step: string
  title: string
  tool: string
  body: string
  icon: typeof FileText
  tone: 'signal' | 'diagram' | 'ink'
  requires?: 'llamaparse' | 'vision' | 'llm_answers'
  detail: string[]
}

const STAGES: Stage[] = [
  {
    id: 'parse',
    step: '01',
    title: 'Parse text & tables',
    tool: 'LlamaParse → Markdown',
    body: 'Layout-aware extraction keeps table rows, columns and headings intact instead of flattening them into a text blob.',
    icon: ScanText,
    tone: 'signal',
    requires: 'llamaparse',
    detail: ['result_type="markdown"', 'per-page documents', 'fallback: PyMuPDF text layer'],
  },
  {
    id: 'vision',
    step: '02',
    title: 'See every figure',
    tool: 'PyMuPDF + Gemini 2.5 Flash',
    body: 'Pages containing images or vector drawings are rendered at 2× and described — layout, chart values, diagram labels, arrow directions.',
    icon: Eye,
    tone: 'diagram',
    requires: 'vision',
    detail: ['get_images / get_drawings', 'page render @ 2× matrix', 'rate-limit aware'],
  },
  {
    id: 'chunk',
    step: '03',
    title: 'Fuse and chunk',
    tool: 'RecursiveCharacterTextSplitter',
    body: 'Page text is concatenated with [VISUAL ANALYSIS OF PAGE n] blocks so a chunk can carry both the prose and the figure description.',
    icon: Layers,
    tone: 'ink',
    detail: ['chunk_size = 1200', 'chunk_overlap = 400', 'recursive separators'],
  },
  {
    id: 'embed',
    step: '04',
    title: 'Index twice',
    tool: 'FAISS + BM25',
    body: 'Each chunk gets a dense sentence-transformer embedding and a sparse keyword representation, so conceptual and exact-match queries both work.',
    icon: Database,
    tone: 'signal',
    detail: ['all-MiniLM-L6-v2', 'FAISS persisted locally', 'BM25 k = 6'],
  },
  {
    id: 'hybrid',
    step: '05',
    title: 'Retrieve in hybrid',
    tool: 'EnsembleRetriever',
    body: 'Dense and sparse rankings are blended with fixed weights, then the best six chunks become the answer context.',
    icon: Search,
    tone: 'diagram',
    detail: ['weights [0.5, 0.5]', 'k = 6', 'duplicate collapse'],
  },
  {
    id: 'answer',
    step: '06',
    title: 'Answer on the record',
    tool: 'Groq · openai/gpt-oss-20b',
    body: 'A fixed analyst prompt with a five-turn history window forces the model to stay grounded: figures first, exact numbers, no approximation.',
    icon: BrainCircuit,
    tone: 'ink',
    requires: 'llm_answers',
    detail: ['temperature 0.1', 'history = 5 turns', 'refuses when absent'],
  },
]

function StageCard({
  stage,
  active,
  onSelect,
  caps,
  index,
}: {
  stage: Stage
  active: boolean
  onSelect: () => void
  caps: Capabilities | null
  index: number
}) {
  const Icon = stage.icon
  const configured = stage.requires ? Boolean(caps?.[stage.requires]) || false : true
  const toneRing =
    stage.tone === 'diagram' ? 'text-diagram-600' : stage.tone === 'signal' ? 'text-signal-600' : 'text-ink-1'

  return (
    <motion.button
      type="button"
      onClick={onSelect}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.5, delay: index * 0.05, ease: [0.16, 1, 0.3, 1] }}
      className={cn(
        'group relative flex w-full flex-col gap-2 border-l-2 bg-paper-0 p-4 text-left transition-all duration-200',
        'hover:bg-paper-1',
        active ? 'border-l-signal-500 shadow-lift' : 'border-l-rule-2',
      )}
      aria-pressed={active}
    >
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] tracking-[0.16em] text-ink-4">{stage.step}</span>
        <span
          className={cn(
            'h-1.5 w-1.5 rounded-full',
            configured ? 'bg-diagram-500' : 'bg-amber-soft ring-1 ring-amber-line',
          )}
          title={configured ? 'Service configured' : 'Service not configured in this deployment'}
        />
      </div>
      <Icon size={17} className={cn('transition-transform duration-300 group-hover:-translate-y-0.5', toneRing)} />
      <p className="text-[13.5px] font-semibold leading-tight tracking-[-0.01em] text-ink-0">{stage.title}</p>
      <p className="font-mono text-[10px] leading-relaxed text-ink-3">{stage.tool}</p>
    </motion.button>
  )
}

export function PipelineDiagram({ capabilities }: { capabilities: Capabilities | null }) {
  const [active, setActive] = useState<StageId>('vision')
  const sectionRef = useRef<HTMLDivElement>(null)
  const reducedMotion = useReducedMotion()
  const inView = useInView(sectionRef, { once: true, margin: '-80px' })

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start 0.9', 'end 0.4'],
  })
  const flowWidth = useTransform(scrollYProgress, [0, 1], ['0%', '100%'])

  const stage = STAGES.find((s) => s.id === active) ?? STAGES[0]

  return (
    <section id="pipeline" className="relative border-t border-rule-1 bg-paper-0" ref={sectionRef}>
      <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-24">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="label-mono">02 — How it works</p>
            <h2 className="mt-3 max-w-xl font-display text-[34px] leading-[1.05] tracking-[-0.02em] text-ink-0 sm:text-[44px]">
              A pipeline that reads prose <em className="italic text-signal-600">and</em> pictures.
            </h2>
          </div>
          <p className="max-w-sm text-[13.5px] leading-relaxed text-ink-2">
            Six stages, all preserved from the original implementation. Select a stage to see the
            exact configuration DocuLens runs with.
          </p>
        </div>

        {/* connector */}
        <div className="relative mt-12 hidden lg:block">
          <div className="absolute left-0 right-0 top-0 h-px bg-rule-1" />
          <motion.div
            className="absolute left-0 top-0 h-px bg-gradient-to-r from-signal-500 via-diagram-500 to-ink-0"
            style={reducedMotion ? { width: '100%' } : { width: flowWidth }}
          />
          <div className="grid grid-cols-6 gap-0 pt-px">
            {STAGES.map((s) => (
              <div key={s.id} className="relative px-0.5">
                <span
                  className={cn(
                    'absolute -top-[3px] left-0 h-[7px] w-[7px] rounded-full border bg-paper-0',
                    active === s.id ? 'border-signal-500 ring-2 ring-signal-100' : 'border-rule-2',
                  )}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
          {STAGES.map((s, index) => (
            <StageCard
              key={s.id}
              stage={s}
              index={index}
              active={active === s.id}
              onSelect={() => setActive(s.id)}
              caps={capabilities}
            />
          ))}
        </div>

        {/* detail panel */}
        <div className="mt-4 grid gap-4 rounded-xl border border-rule-1 bg-paper-1 p-5 sm:p-7 lg:grid-cols-[1.35fr_1fr]">
          <div>
            <motion.div
              key={`${stage.id}-body`}
              initial={inView ? { opacity: 0, y: 6 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28 }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Waypoints size={14} className="text-signal-600" />
                <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink-0">{stage.title}</h3>
                <span className="rounded border border-rule-2 bg-paper-0 px-1.5 py-0.5 font-mono text-[10px] text-ink-3">
                  {stage.tool}
                </span>
              </div>
              <p className="mt-2.5 max-w-prose text-[13.5px] leading-relaxed text-ink-2">{stage.body}</p>
            </motion.div>
            <ul className="mt-4 flex flex-wrap gap-1.5">
              {stage.detail.map((d) => (
                <li
                  key={d}
                  className="rounded-md border border-rule-1 bg-paper-0 px-2 py-1 font-mono text-[10.5px] text-ink-2"
                >
                  {d}
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-lg border border-rule-1 bg-paper-0 p-4">
            <p className="label-mono">In this deployment</p>
            <ul className="mt-3 space-y-2 text-[12px]">
              {[
                { label: 'LlamaParse', on: capabilities?.llamaparse },
                { label: 'Gemini vision', on: capabilities?.vision },
                { label: 'Groq answers', on: capabilities?.llm_answers },
              ].map((row) => (
                <li key={row.label} className="flex items-center justify-between gap-3">
                  <span className="text-ink-2">{row.label}</span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em]',
                      row.on
                        ? 'border-diagram-100 bg-diagram-50 text-diagram-600'
                        : 'border-amber-line bg-amber-soft text-amber-ink',
                    )}
                  >
                    <span className={cn('h-1 w-1 rounded-full', row.on ? 'bg-diagram-500' : 'bg-amber-ink')} />
                    {row.on ? 'configured' : 'fallback'}
                  </span>
                </li>
              ))}
              <li className="flex items-center justify-between gap-3 border-t border-rule-1 pt-2">
                <span className="text-ink-2">Retrieval</span>
                <span className="font-mono text-[10px] text-ink-3">
                  k={capabilities?.retrieval_config.k ?? 6} ·{' '}
                  {capabilities?.retrieval_config.weights.faiss ?? 0.5}/
                  {capabilities?.retrieval_config.weights.bm25 ?? 0.5}
                </span>
              </li>
            </ul>
            <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-4">
              <Boxes size={11} className="mt-0.5 shrink-0" />
              Fallback stages are labelled in the UI; answers from un-configured services are never
              presented as model output.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
