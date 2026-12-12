import {
  ArrowRight,
  ArrowUpRight,
  Download,
  FileText,
  Github,
} from 'lucide-react'
import { useCallback } from 'react'
import type { ColorTheme } from '../../hooks/useTheme'
import type { DocumentInfo } from '../../lib/types'
import { useApp } from '../../store/app'
import { toast } from '../../store/toasts'
import { LogoLockup } from '../brand/Logo'
import { EvidencePreview } from './EvidencePreview'
import { Button } from '../ui/Button'
import { ThemeToggle } from '../ui/ThemeToggle'

const SAMPLE_URL = '/samples/doculens-sample-northwind-report.pdf'

type LandingPageProps = {
  onOpen: () => void
  onOpenExtraction: () => void
  onOpenComparison: () => void
  document: DocumentInfo | null
  documentReady: boolean
  theme: ColorTheme
  onToggleTheme: () => void
}

function useSamplePdf() {
  const upload = useApp((state) => state.upload)
  const status = useApp((state) => state.status)
  const currentDocument = useApp((state) => state.document)

  return useCallback(async () => {
    if (
      currentDocument
      && status === 'ready'
      && !window.confirm(`Loading the sample replaces “${currentDocument.name}” and clears its conversation. Continue?`)
    ) return

    try {
      const response = await fetch(SAMPLE_URL)
      if (!response.ok) throw new Error(`Sample not found (${response.status})`)
      const blob = await response.blob()
      const file = new File([blob], 'doculens-sample-northwind-report.pdf', { type: 'application/pdf' })
      await upload(file)
    } catch (error) {
      toast.error(
        'Could not load the sample',
        error instanceof Error ? error.message : 'Try uploading your own PDF instead.',
      )
    }
  }, [currentDocument, status, upload])
}

function Header({ theme, onToggleTheme }: Pick<LandingPageProps, 'theme' | 'onToggleTheme'>) {
  return (
    <header className="sticky top-0 z-50 border-b border-rule-1 bg-paper-1/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1160px] items-center gap-4 px-5 sm:px-8">
        <a href="#top" aria-label="DocuLens home" className="shrink-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-400">
          <LogoLockup size={23} />
        </a>
        <a
          href="#workflows"
          className="ml-4 hidden text-[12px] text-ink-3 transition-colors hover:text-ink-0 sm:inline"
        >
          Workflows
        </a>
        <div className="ml-auto">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} compact />
        </div>
      </div>
    </header>
  )
}

function Hero({
  onOpen,
  document: doc,
  documentReady,
}: Pick<LandingPageProps, 'onOpen' | 'document' | 'documentReady'>) {
  const loadSample = useSamplePdf()

  return (
    <section id="top" className="relative border-b border-rule-1">
      <div className="landing-ambient pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="mx-auto grid max-w-[1160px] grid-cols-1 items-center gap-8 px-5 py-8 sm:px-8 sm:py-12 lg:min-h-[560px] lg:grid-cols-[0.9fr_1.1fr] lg:gap-8 lg:py-8">
        <div className="relative z-10 w-full min-w-0 max-w-[500px]">
          <p className="flex w-full min-w-0 items-center gap-2 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-4">
            <span className="h-px w-6 shrink-0 bg-signal-600" aria-hidden="true" />
            <span className="min-w-0">The PDF workspace that shows its work</span>
          </p>
          <h1 className="mt-5 max-w-[12ch] font-display text-[48px] leading-[0.98] tracking-[-0.04em] text-ink-0 sm:text-[60px] lg:text-[68px]">
            Ask the PDF.
            <br />
            <span className="text-signal-700">Keep the page.</span>
          </h1>
          <p className="mt-5 max-w-[43ch] text-[14px] leading-[1.75] text-ink-2 sm:text-[15px]">
            Ask questions with page-linked evidence, extract reviewable facts for CSV export, and compare two PDFs through page-attributed text changes.
          </p>

          {documentReady && doc && (
            <p className="mt-4 flex min-w-0 items-center gap-2 text-[11.5px] text-diagram-600">
              <FileText size={13} className="shrink-0" />
              <span className="truncate">{doc.name} · {doc.pages} pages ready</span>
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button variant="primary" size="lg" onClick={onOpen} trailing={<ArrowRight size={15} />}>
              {documentReady && doc ? 'Resume workspace' : 'Open workspace'}
            </Button>
            <button
              type="button"
              onClick={loadSample}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-2 text-[12px] font-medium text-ink-3 transition-colors hover:text-signal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-400"
            >
              <Download size={13} />
              Try a sample PDF
            </button>
          </div>
        </div>

        <div className="mx-auto w-full max-w-[620px]">
          <EvidencePreview />
        </div>
      </div>
    </section>
  )
}

function WorkflowPicker({
  onAsk,
  onExtract,
  onCompare,
}: {
  onAsk: () => void
  onExtract: () => void
  onCompare: () => void
}) {
  const workflows = [
    { title: 'Ask a document', description: 'Get answers with page citations.', onClick: onAsk },
    { title: 'Extract facts', description: 'Review and export selected fields.', onClick: onExtract },
    { title: 'Compare PDFs', description: 'Review one version pair side by side.', onClick: onCompare },
  ]

  return (
    <section id="workflows" className="bg-paper-1">
      <div className="mx-auto max-w-[1160px] px-5 py-9 sm:px-8 sm:py-12">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ink-0">One PDF. Three ways to work.</h2>
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-4">Choose a starting point</span>
        </div>
        <div className="mt-5 grid border-y border-rule-2 md:grid-cols-3">
          {workflows.map((workflow, index) => (
            <button
              key={workflow.title}
              type="button"
              onClick={workflow.onClick}
              className="group flex min-h-[84px] items-start gap-3 border-b border-rule-1 py-4 text-left transition-colors last:border-b-0 hover:bg-paper-2/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-signal-400 md:border-b-0 md:px-5 md:py-5 md:even:border-x md:first:pl-0 md:last:pr-0"
            >
              <span className="pt-0.5 font-mono text-[10px] tracking-[0.12em] text-signal-700">0{index + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-3 text-[13px] font-semibold text-ink-0">
                  {workflow.title}
                  <ArrowUpRight size={13} className="shrink-0 text-ink-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-signal-600" />
                </span>
                <span className="mt-1 block text-[11px] leading-relaxed text-ink-3">{workflow.description}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="border-t border-rule-1 bg-paper-0">
      <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-4 px-5 py-5 text-[10.5px] text-ink-4 sm:px-8">
        <LogoLockup size={20} />
        <a
          href="https://github.com/Shrushti77/DocuLens"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 transition-colors hover:text-ink-1"
        >
          Source code <ArrowUpRight size={10} />
          <Github size={11} />
        </a>
      </div>
    </footer>
  )
}

export function LandingPage(props: LandingPageProps) {
  return (
    <div className="min-h-dvh bg-paper-1 text-ink-1">
      <Header theme={props.theme} onToggleTheme={props.onToggleTheme} />
      <main>
        <Hero
          onOpen={props.onOpen}
          document={props.document}
          documentReady={props.documentReady}
        />
        <WorkflowPicker
          onAsk={props.onOpen}
          onExtract={props.onOpenExtraction}
          onCompare={props.onOpenComparison}
        />
      </main>
      <Footer />
    </div>
  )
}
