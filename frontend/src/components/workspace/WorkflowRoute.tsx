import { ArrowLeft } from 'lucide-react'
import type { ColorTheme } from '../../hooks/useTheme'
import type { DocumentInfo } from '../../lib/types'
import { LogoLockup } from '../brand/Logo'
import { ThemeToggle } from '../ui/ThemeToggle'
import { ComparisonDialog } from './ComparisonDialog'
import { ExtractionDialog } from './ExtractionDialog'
import { UploadStage } from './UploadStage'

export type WorkflowRouteKind = 'compare' | 'extract'

export function WorkflowRoute({
  workflow,
  document,
  documentReady,
  theme,
  onToggleTheme,
  onBack,
  onOpenEvidence,
}: {
  workflow: WorkflowRouteKind
  document: DocumentInfo | null
  documentReady: boolean
  theme: ColorTheme
  onToggleTheme: () => void
  onBack: () => void
  onOpenEvidence: (page: number | null, quote: string | null) => void
}) {
  const isCompare = workflow === 'compare'
  const title = isCompare ? 'Compare PDFs' : 'Extract facts'

  return (
    <div className="min-h-dvh bg-paper-1 text-ink-1">
      <header className="sticky top-0 z-[140] h-14 border-b border-rule-1 bg-paper-0/95 backdrop-blur-xl">
        <div className="mx-auto flex h-full max-w-[1440px] items-center gap-3 px-4 sm:px-6">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-[11.5px] font-medium text-ink-3 transition-colors hover:bg-paper-2 hover:text-ink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-400"
            aria-label="Back to the previous page"
          >
            <ArrowLeft size={13} />
            <span className="hidden sm:inline">Back</span>
          </button>
          <span className="h-5 w-px bg-rule-1" aria-hidden="true" />
          <div className="shrink-0">
            <LogoLockup size={22} />
          </div>
          <span className="hidden h-5 w-px bg-rule-1 sm:block" aria-hidden="true" />
          <span className="truncate text-[12px] font-medium text-ink-1">{title}</span>
          <div className="ml-auto">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} compact />
          </div>
        </div>
      </header>

      {documentReady && document ? (
        isCompare ? (
          <ComparisonDialog
            open
            onClose={onBack}
            document={document}
            presentation="page"
          />
        ) : (
          <ExtractionDialog
            open
            onClose={onBack}
            document={document}
            onOpenEvidence={onOpenEvidence}
            presentation="page"
          />
        )
      ) : (
        <main id="workflow-main" className="mx-auto max-w-[1000px] px-3 pb-12 pt-5 sm:px-6 sm:pt-9">
          <UploadStage workflow={workflow} />
        </main>
      )}
    </div>
  )
}
