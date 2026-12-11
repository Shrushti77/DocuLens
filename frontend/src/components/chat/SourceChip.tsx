import { Eye, FileText } from 'lucide-react'
import { cn } from '../../lib/cn'
import type { RetrievedChunk } from '../../lib/types'

/** Compact provenance chip: real page number from the retrieved chunk. */
export function SourceChip({
  chunk,
  active,
  onClick,
}: {
  chunk: RetrievedChunk
  active?: boolean
  onClick?: () => void
}) {
  const label = chunk.page ? `p.${chunk.page}` : `chunk ${chunk.index + 1}`
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors',
        active
          ? 'border-signal-400 bg-signal-50 text-signal-700'
          : 'border-rule-2 bg-paper-0 text-ink-3 hover:border-signal-200 hover:text-signal-700',
      )}
      title={chunk.visual ? 'Visual analysis block' : 'Text / table passage'}
    >
      {chunk.visual ? <Eye size={9} /> : <FileText size={9} />}
      {label}
    </button>
  )
}
