import { motion, useReducedMotion } from 'framer-motion'
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Check,
  Download,
  Eye,
  FileText,
  Github,
  Grid3x3,
  Layers,
  ScanLine,
  Table2,
  TriangleAlert,
  Workflow,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { cn } from '../../lib/cn'
import type { Capabilities, DocumentInfo } from '../../lib/types'
import { useApp } from '../../store/app'
import { toast } from '../../store/toasts'
import { LogoLockup, DocuLensMark } from '../brand/Logo'
import { PipelineDiagram } from '../pipeline/PipelineDiagram'
import { HeroScene } from '../three/HeroScene'
import { Badge, Button, Kbd } from '../ui/Button'

const SAMPLE_URL = '/samples/doculens-sample-northwind-report.pdf'

const MODALITIES = [
  {
    icon: FileText,
    title: 'Written text',
    body: 'Body copy, headings and captions, extracted with layout awareness rather than a naive text dump.',
    tone: 'signal' as const,
    examples: ['Headings', 'Captions', 'Footnotes'],
  },
  {
    icon: Table2,
    title: 'Tables',
    body: 'Rows and columns survive as Markdown, so a question about “2024 vs 2023” cannot silently swap columns.',
    tone: 'ink' as const,
    examples: ['Segment tables', 'Financials', 'Comparisons'],
  },
  {
    icon: BarChart3,
    title: 'Charts & graphs',
    body: 'The page is rendered and read as an image: axis labels, legend meaning, series values and trends.',
    tone: 'diagram' as const,
    examples: ['Bar & line', 'Axis values', 'Trends'],
  },
  {
    icon: Grid3x3,
    title: 'Figures & diagrams',
    body: 'Spatial descriptions record what sits at the centre, the top, the bottom — and which arrow points where.',
    tone: 'violet' as const,
    examples: ['Layout', 'Labels', 'Arrow direction'],
  },
]

function useSamplePdf() {
  const upload = useApp((s) => s.upload)
  const status = useApp((s) => s.status)
  const busy = status === 'uploading' || status === 'processing'

  const load = useCallback(async () => {
    try {
      const res = await fetch(SAMPLE_URL)
      if (!res.ok) throw new Error(`Sample not found (${res.status})`)
      const blob = await res.blob()
      const file = new File([blob], 'doculens-sample-northwind-report.pdf', { type: 'application/pdf' })
      await upload(file)
    } catch (error) {
      toast.error(
        'Could not load the sample',
        error instanceof Error ? error.message : 'Try uploading your own PDF instead.',
      )
    }
  }, [upload])

  return { load, busy }
}

function Header({
  onOpen,
  onPalette,
  document: doc,
  documentReady,
}: {
  onOpen: () => void
  onPalette: () => void
  document: DocumentInfo | null
  documentReady: boolean
}) {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const handler = () => setScrolled(window.scrollY > 12)
    handler()
    window.addEventListener('scroll', handler, { passive: true })
    return () => window.removeEventListener('scroll', handler)
  }, [])

  return (
    <header
      className={cn(
        'sticky top-0 z-50 border-b transition-colors duration-300',
        scrolled ? 'border-rule-1 bg-paper-1/88 backdrop-blur-md' : 'border-transparent bg-transparent',
      )}
    >
      <div className="mx-auto flex h-16 max-w-[1200px] items-center gap-4 px-5 sm:px-8">
        <LogoLockup size={26} />
        <nav className="ml-6 hidden items-center gap-1 md:flex" aria-label="Sections">
          {[
            ['Pipeline', '#pipeline'],
            ['Modalities', '#modalities'],
            ['Sample', '#sample'],
            ['Limits', '#limits'],
          ].map(([label, href]) => (
            <a
              key={href}
              href={href}
              className="rounded-md px-2.5 py-1.5 text-[13px] text-ink-2 transition-colors hover:bg-ink-0/[0.05] hover:text-ink-0"
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {documentReady && doc && (
            <button
              type="button"
              onClick={onOpen}
              title={`Resume ${doc.name}`}
              className="hidden max-w-[220px] items-center gap-1.5 rounded-md border border-diagram-100 bg-diagram-50 px-2 py-1.5 text-[11.5px] font-medium text-diagram-600 transition-colors hover:border-diagram-500/40 md:flex"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-diagram-500" />
              <span className="truncate">Resume · {doc.name}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onPalette}
            className="hidden items-center gap-1.5 rounded-md border border-rule-2 bg-paper-0 px-2 py-1.5 text-[11.5px] text-ink-3 shadow-raise transition-colors hover:text-ink-1 sm:flex"
          >
            <Kbd>⌘K</Kbd> Commands
          </button>
          <Button variant="primary" size="sm" onClick={onOpen} trailing={<ArrowRight size={13} />}>
            Open workspace
          </Button>
        </div>
      </div>
    </header>
  )
}

function Hero({
  onOpen,
  onPalette,
  document: doc,
  documentReady,
}: {
  onOpen: () => void
  onPalette: () => void
  document: DocumentInfo | null
  documentReady: boolean
}) {
  const { load, busy } = useSamplePdf()
  const reduced = useReducedMotion()

  const container = {
    hidden: {},
    show: { transition: { staggerChildren: reduced ? 0 : 0.07, delayChildren: 0.05 } },
  }
  const item = {
    hidden: { opacity: 0, y: reduced ? 0 : 14 },
    show: { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.16, 1, 0.3, 1] as const } },
  }

  return (
    <section className="relative overflow-hidden">
      <div className="mx-auto grid max-w-[1200px] items-center gap-6 px-5 pb-10 pt-10 sm:px-8 lg:grid-cols-[1.02fr_0.98fr] lg:gap-10 lg:pb-16 lg:pt-16">
        <motion.div variants={container} initial="hidden" animate="show" className="relative z-10">
          <motion.div variants={item} className="flex items-center gap-2">
            <Badge tone="signal" dot>
              Multimodal RAG · no extension required
            </Badge>
            <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-ink-4">web app</span>
          </motion.div>

          <motion.h1
            variants={item}
            className="mt-6 max-w-[15ch] font-display text-[46px] leading-[0.94] tracking-[-0.025em] text-ink-0 sm:text-[62px] lg:text-[70px]"
          >
            Read the page.
            <br />
            <span className="text-signal-600">Not just the</span> text.
          </motion.h1>

          <motion.p variants={item} className="mt-6 max-w-[46ch] text-[15px] leading-relaxed text-ink-2">
            DocuLens is a document intelligence workspace for PDFs that hide their meaning in
            charts, diagrams and tables. It parses the prose, <em className="not-italic font-medium text-ink-0">looks</em> at
            every visual page, then answers questions across both.
          </motion.p>

          <motion.div variants={item} className="mt-8 flex flex-wrap items-center gap-2.5">
            <Button variant="primary" size="lg" onClick={onOpen} trailing={<ArrowRight size={15} />}>
              {documentReady && doc ? 'Resume the workspace' : 'Open the workspace'}
            </Button>
            <Button variant="secondary" size="lg" onClick={load} loading={busy} leading={<Download size={14} />}>
              {busy ? 'Processing sample' : 'Try the sample report'}
            </Button>
          </motion.div>

          <motion.dl variants={item} className="mt-10 grid max-w-md grid-cols-3 gap-px overflow-hidden rounded-lg border border-rule-1 bg-rule-1">
            {[
              ['Hybrid retrieval', 'FAISS + BM25'],
              ['Vision pass', 'per visual page'],
              ['Grounded answers', 'document only'],
            ].map(([label, value]) => (
              <div key={label} className="bg-paper-0 px-3 py-3">
                <dt className="font-mono text-[9px] uppercase tracking-[0.12em] text-ink-4">{label}</dt>
                <dd className="mt-1 text-[12.5px] font-medium leading-tight text-ink-1">{value}</dd>
              </div>
            ))}
          </motion.dl>

          {documentReady && doc && (
            <motion.p variants={item} className="mt-5 flex items-center gap-2 text-[11.5px] text-diagram-600">
              <FileText size={12} />
              <span>
                <span className="font-medium">{doc.name}</span> is still indexed — {doc.pages} pages,{' '}
                {doc.chunks} chunks, {doc.visual_pages.length} visual.
              </span>
            </motion.p>
          )}
          <motion.p variants={item} className="mt-5 flex items-center gap-1.5 text-[11.5px] text-ink-4">
            <ScanLine size={12} />
            Works with selectable-text and scanned-style PDFs · charts must be readable when rendered
          </motion.p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: reduced ? 1 : 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          className="relative -mx-5 sm:mx-0"
        >
          <HeroScene className="rounded-none border-y border-rule-1 bg-paper-1 sm:rounded-xl sm:border" />
          <div className="pointer-events-none absolute -left-2 top-6 hidden font-mono text-[9px] uppercase tracking-[0.16em] text-ink-4 lg:block">
            <span className="block">fig. 00</span>
            <span className="block text-ink-3">document core</span>
          </div>
        </motion.div>
      </div>
      <button
        type="button"
        onClick={onPalette}
        className="sr-only"
        aria-hidden
        tabIndex={-1}
      >
        Commands
      </button>
    </section>
  )
}

function Modalities() {
  const reduced = useReducedMotion()
  return (
    <section id="modalities" className="border-t border-rule-1 bg-paper-1">
      <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-24">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="label-mono">01 — What it understands</p>
            <h2 className="mt-3 max-w-lg font-display text-[34px] leading-[1.05] tracking-[-0.02em] text-ink-0 sm:text-[44px]">
              Four kinds of evidence, one index.
            </h2>
          </div>
          <p className="max-w-sm text-[13.5px] leading-relaxed text-ink-2">
            Text extractors drop figures. Vision models cannot read a 40-page report unaided. DocuLens
            fuses both into a single retrievable corpus.
          </p>
        </div>

        <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {MODALITIES.map((m, index) => {
            const Icon = m.icon
            return (
              <motion.article
                key={m.title}
                initial={{ opacity: 0, y: reduced ? 0 : 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-60px' }}
                transition={{ duration: 0.5, delay: index * 0.06, ease: [0.16, 1, 0.3, 1] }}
                className="group relative flex flex-col overflow-hidden rounded-xl border border-rule-1 bg-paper-0 p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-rule-2 hover:shadow-lift"
              >
                <div className="flex items-start justify-between">
                  <span
                    className={cn(
                      'flex h-9 w-9 items-center justify-center rounded-lg border',
                      m.tone === 'signal' && 'border-signal-200 bg-signal-50 text-signal-600',
                      m.tone === 'diagram' && 'border-diagram-100 bg-diagram-50 text-diagram-600',
                      m.tone === 'violet' && 'border-[#d9d2f8] bg-violet-soft text-violet-ink',
                      m.tone === 'ink' && 'border-rule-2 bg-paper-2 text-ink-1',
                    )}
                  >
                    <Icon size={16} />
                  </span>
                  <span className="font-mono text-[10px] text-ink-4">{String(index + 1).padStart(2, '0')}</span>
                </div>
                <h3 className="mt-4 text-[14.5px] font-semibold tracking-[-0.01em] text-ink-0">{m.title}</h3>
                <p className="mt-1.5 flex-1 text-[12.5px] leading-relaxed text-ink-2">{m.body}</p>
                <ul className="mt-4 flex flex-wrap gap-1">
                  {m.examples.map((e) => (
                    <li key={e} className="rounded border border-rule-1 bg-paper-1 px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-3">
                      {e}
                    </li>
                  ))}
                </ul>
                <span className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-signal-400/0 to-transparent transition-all duration-500 group-hover:via-signal-400/60" />
              </motion.article>
            )
          })}
        </div>
      </div>
    </section>
  )
}

function SampleSection() {
  const { load, busy } = useSamplePdf()
  return (
    <section id="sample" className="border-t border-rule-1 bg-paper-0">
      <div className="mx-auto grid max-w-[1200px] gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:py-24">
        <div>
          <p className="label-mono">03 — Try it in one click</p>
          <h2 className="mt-3 font-display text-[34px] leading-[1.05] tracking-[-0.02em] text-ink-0 sm:text-[42px]">
            A five-page report with every modality inside.
          </h2>
          <p className="mt-4 max-w-md text-[13.5px] leading-relaxed text-ink-2">
            The bundled sample is a fictional operations review: prose, a segment table, a bar-and-line
            chart and a labelled operating-model diagram. It exists so you can test the pipeline
            without hunting for a PDF.
          </p>
          <div className="mt-6 flex flex-wrap gap-2.5">
            <Button variant="primary" onClick={load} loading={busy} leading={<Layers size={14} />}>
              {busy ? 'Processing…' : 'Index the sample'}
            </Button>
            <a href={SAMPLE_URL} target="_blank" rel="noreferrer">
              <Button variant="secondary" trailing={<ArrowUpRight size={13} />}>
                View the PDF
              </Button>
            </a>
          </div>
          <ul className="mt-6 space-y-1.5">
            {[
              'Page 2 — revenue table, 2023 vs 2024',
              'Page 3 — bar chart with quarterly line series',
              'Page 4 — circular diagram, “Fleet Reliability” at the centre',
            ].map((line) => (
              <li key={line} className="flex items-start gap-2 text-[12px] text-ink-2">
                <Check size={12} className="mt-0.5 shrink-0 text-diagram-500" />
                {line}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative overflow-hidden rounded-xl border border-rule-1 bg-paper-1 p-1.5 shadow-lift">
          <div className="flex items-center gap-1.5 border-b border-rule-1 px-2.5 py-2">
            <span className="h-2 w-2 rounded-full bg-rule-2" />
            <span className="h-2 w-2 rounded-full bg-rule-2" />
            <span className="h-2 w-2 rounded-full bg-rule-2" />
            <span className="ml-2 font-mono text-[10px] text-ink-4">doculens-sample-northwind-report.pdf</span>
            <span className="ml-auto font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-4">5 pages</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 p-1.5">
            {[
              { label: 'Cover & contents', hint: 'text' },
              { label: 'Revenue table', hint: 'table' },
              { label: 'Figure 1 · chart', hint: 'visual' },
              { label: 'Figure 2 · diagram', hint: 'visual' },
            ].map((tile) => (
              <div
                key={tile.label}
                className="group relative flex aspect-[4/3] flex-col justify-between overflow-hidden rounded-lg border border-rule-1 bg-paper-0 p-3"
              >
                <div className="absolute inset-0 bg-blueprint opacity-40" />
                <div className="relative flex items-center justify-between">
                  <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-ink-4">{tile.hint}</span>
                  {tile.hint === 'visual' ? (
                    <Eye size={11} className="text-diagram-500" />
                  ) : (
                    <FileText size={11} className="text-ink-4" />
                  )}
                </div>
                <div className="relative">
                  <p className="text-[12px] font-medium leading-tight text-ink-1">{tile.label}</p>
                  <div className="mt-1.5 space-y-1">
                    {[80, 60, 42].map((w, i) => (
                      <span key={i} className="block h-[3px] rounded-full bg-rule-1" style={{ width: `${w}%` }} />
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

function LimitsSection({ capabilities }: { capabilities: Capabilities | null }) {
  const rows = [
    {
      title: 'Single document, single session',
      body: 'The backend keeps one shared index and conversation per process — exactly like the original. Multi-user and multi-document workspaces are not implemented.',
    },
    {
      title: 'External services are required for the full pipeline',
      body: 'Vision needs a Gemini key, parsing needs Llama Cloud, answers need Groq. Without them DocuLens labels the fallback rather than pretending.',
    },
    {
      title: 'Vision is per page, not per figure',
      body: 'The whole page is rendered and described, so very dense pages can produce longer descriptions and the 2.5 s spacing adds processing time.',
    },
    {
      title: 'Retrieval is as configured upstream',
      body: 'Hybrid k=6 with 0.5/0.5 weights and 1200/400 chunks. Those values are preserved deliberately, not tuned for this UI.',
    },
  ]

  return (
    <section id="limits" className="border-t border-rule-1 bg-paper-1">
      <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-24">
        <p className="label-mono">04 — Honest boundaries</p>
        <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <h2 className="max-w-lg font-display text-[34px] leading-[1.05] tracking-[-0.02em] text-ink-0 sm:text-[44px]">
            What DocuLens does <em className="italic">not</em> do.
          </h2>
          <p className="max-w-sm text-[13px] leading-relaxed text-ink-2">
            Portfolio software should be explicit about scope. These are current constraints, not
            roadmap promises.
          </p>
        </div>
        <div className="mt-10 grid gap-3 sm:grid-cols-2">
          {rows.map((row, index) => (
            <motion.div
              key={row.title}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-50px' }}
              transition={{ duration: 0.45, delay: index * 0.05 }}
              className="flex gap-3 rounded-xl border border-rule-1 bg-paper-0 p-4"
            >
              <TriangleAlert size={15} className="mt-0.5 shrink-0 text-amber-ink" />
              <div>
                <h3 className="text-[13.5px] font-semibold leading-snug text-ink-0">{row.title}</h3>
                <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">{row.body}</p>
              </div>
            </motion.div>
          ))}
        </div>
        <div className="mt-6 flex flex-col gap-3 rounded-xl border border-rule-2 bg-paper-0 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Workflow size={18} className="text-signal-600" />
            <div>
              <p className="text-[13px] font-medium text-ink-0">
                This deployment: {capabilities?.mode === 'full' ? 'full pipeline' : 'demo fallback'}
              </p>
              <p className="text-[11.5px] text-ink-3">
                Vision {capabilities?.vision ? 'configured' : 'off'} · LlamaParse{' '}
                {capabilities?.llamaparse ? 'configured' : 'off'} · Groq{' '}
                {capabilities?.llm_answers ? 'configured' : 'off'}
              </p>
            </div>
          </div>
          <Badge tone={capabilities?.mode === 'full' ? 'diagram' : 'amber'}>
            {capabilities?.mode === 'full' ? 'all services live' : 'explicit fallback'}
          </Badge>
        </div>
      </div>
    </section>
  )
}

function Footer({ onOpen }: { onOpen: () => void }) {
  return (
    <footer className="border-t border-rule-1 bg-ink-0 text-paper-0">
      <div className="mx-auto max-w-[1200px] px-5 py-12 sm:px-8">
        <div className="flex flex-col gap-8 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <DocuLensMark size={26} tone="inverse" />
              <span className="text-[16px] font-semibold tracking-[-0.02em]">DocuLens</span>
            </div>
            <p className="mt-3 max-w-xs text-[12.5px] leading-relaxed text-white/55">
              Multimodal document intelligence for PDFs. Built with FastAPI, LangChain, FAISS, BM25,
              Gemini vision and Groq, on a React + Three.js front end.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8 text-[12.5px] sm:gap-14">
            <div>
              <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-white/35">Product</p>
              <ul className="mt-3 space-y-2 text-white/70">
                <li>
                  <button type="button" onClick={onOpen} className="transition-colors hover:text-white">
                    Workspace
                  </button>
                </li>
                <li>
                  <a href="#pipeline" className="transition-colors hover:text-white">
                    Pipeline
                  </a>
                </li>
                <li>
                  <a href="#limits" className="transition-colors hover:text-white">
                    Limitations
                  </a>
                </li>
              </ul>
            </div>
            <div>
              <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-white/35">Reference</p>
              <ul className="mt-3 space-y-2 text-white/70">
                <li>
                  <a href="/docs" className="inline-flex items-center gap-1 transition-colors hover:text-white">
                    API docs <ArrowUpRight size={11} />
                  </a>
                </li>
                <li>
                  <a
                    href="https://github.com"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 transition-colors hover:text-white"
                  >
                    <Github size={12} /> Repository
                  </a>
                </li>
                <li className="text-white/40">v2.0.0</li>
              </ul>
            </div>
          </div>
        </div>
        <div className="mt-10 flex flex-col gap-2 border-t border-white/10 pt-5 text-[11px] text-white/40 sm:flex-row sm:items-center sm:justify-between">
          <p>
            DocuLens began as a refactor of an existing multimodal RAG prototype; the retrieval and
            ingestion architecture is preserved and credited in the README.
          </p>
          <p className="shrink-0 font-mono uppercase tracking-[0.1em]">Built for document research</p>
        </div>
      </div>
    </footer>
  )
}

export function LandingPage({
  onOpen,
  onOpenPalette,
  capabilities,
  document: doc,
  documentReady,
}: {
  onOpen: () => void
  onOpenPalette: () => void
  capabilities: Capabilities | null
  document: DocumentInfo | null
  documentReady: boolean
}) {
  return (
    <div className="min-h-dvh bg-paper-1">
      <Header onOpen={onOpen} onPalette={onOpenPalette} document={doc} documentReady={documentReady} />
      <main>
        <Hero onOpen={onOpen} onPalette={onOpenPalette} document={doc} documentReady={documentReady} />
        <Modalities />
        <PipelineDiagram capabilities={capabilities} />
        <SampleSection />
        <LimitsSection capabilities={capabilities} />
      </main>
      <Footer onOpen={onOpen} />
    </div>
  )
}
