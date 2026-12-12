import { AnimatePresence, motion } from 'framer-motion'
import { ArrowDownUp, Download, FileDiff, FileUp, Filter, GitCompareArrows, LoaderCircle, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useDialogFocus } from '../../hooks/useDialogFocus'
import * as api from '../../lib/api'
import { csvCell } from '../../lib/csv'
import type { ComparisonChange, DocumentInfo } from '../../lib/types'
import { useApp } from '../../store/app'
import { toast } from '../../store/toasts'
import { Button } from '../ui/Button'
import { PdfViewer, type PdfViewerHandle } from './PdfViewer'

type ChangeFilter = 'all' | ComparisonChange['kind']

function firstPage(change: ComparisonChange | undefined, side: 'current' | 'comparison'): number {
  const pages = side === 'current' ? change?.current_pages : change?.comparison_pages
  return pages?.[0] ?? 1
}

function safeFilePart(value: string): string {
  return value.replace(/\.pdf$/i, '').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) || 'document'
}

export function ComparisonDialog({
  open,
  onClose,
  document: doc,
  presentation = 'modal',
}: {
  open: boolean
  onClose: () => void
  document: DocumentInfo | null
  presentation?: 'modal' | 'page'
}) {
  const comparison = useApp((state) => state.comparison)
  const setComparison = useApp((state) => state.setComparison)
  const [file, setFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [changeFilter, setChangeFilter] = useState<ChangeFilter>('all')
  const [filterQuery, setFilterQuery] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [comparisonPage, setComparisonPage] = useState(1)
  const currentViewer = useRef<PdfViewerHandle>(null)
  const compareViewer = useRef<PdfViewerHandle>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const dialogRef = useDialogFocus<HTMLDivElement>(open, onClose, true, presentation === 'modal')

  const filterCounts = useMemo(() => {
    const changes = comparison?.changes ?? []
    return {
      all: changes.length,
      added: changes.filter((change) => change.kind === 'added').length,
      removed: changes.filter((change) => change.kind === 'removed').length,
      changed: changes.filter((change) => change.kind === 'changed').length,
    }
  }, [comparison?.changes])

  const filteredChanges = useMemo(() => {
    const query = filterQuery.trim().toLocaleLowerCase()
    return (comparison?.changes ?? [])
      .map((change, index) => ({ change, index }))
      .filter(({ change }) => {
        if (changeFilter !== 'all' && change.kind !== changeFilter) return false
        if (!query) return true
        const searchable = [
          change.kind,
          change.before,
          change.after,
          change.current_pages.join(' '),
          change.comparison_pages.join(' '),
        ].join(' ').toLocaleLowerCase()
        return searchable.includes(query)
      })
  }, [comparison?.changes, changeFilter, filterQuery])

  useEffect(() => {
    if (!open) {
      controllerRef.current?.abort()
      setLoading(false)
    }
  }, [open])

  useEffect(() => {
    if (!comparison) return
    const initial = comparison.changes[0]
    setSelectedIndex(0)
    setCurrentPage(firstPage(initial, 'current'))
    setComparisonPage(firstPage(initial, 'comparison'))
  }, [comparison?.comparison_id])

  const compare = async () => {
    if (!file || loading || !doc) return
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setError('Choose a PDF file to compare.')
      return
    }
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setLoading(true)
    setError('')
    try {
      const response = await api.comparePdf(file, controller.signal)
      if (!response.comparison) throw new Error('The server did not return a comparison result.')
      setComparison(response.comparison)
      toast.success(
        'Comparison ready',
        `${response.comparison.change_count} changed text block${response.comparison.change_count === 1 ? '' : 's'} found.`,
      )
    } catch (reason) {
      if (controller.signal.aborted) return
      const message = reason instanceof Error ? reason.message : 'Comparison failed'
      setError(message)
      toast.error('Comparison failed', message)
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
        setLoading(false)
      }
    }
  }

  const selectChange = (index: number) => {
    const change = comparison?.changes[index]
    if (!change) return
    setSelectedIndex(index)
    const left = firstPage(change, 'current')
    const right = firstPage(change, 'comparison')
    setCurrentPage(left)
    setComparisonPage(right)
    currentViewer.current?.goToPage(left)
    compareViewer.current?.goToPage(right)
  }

  const exportChanges = () => {
    if (!comparison?.changes.length) return
    const records = [
      ['Change type', 'Primary pages', 'Comparison pages', 'Before', 'After'],
      ...comparison.changes.map((change) => [
        change.kind,
        change.current_pages.join('; '),
        change.comparison_pages.join('; '),
        change.before,
        change.after,
      ]),
    ]
    const blob = new Blob([`\uFEFF${records.map((record) => record.map(csvCell).join(',')).join('\r\n')}`], {
      type: 'text/csv;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const anchor = window.document.createElement('a')
    anchor.href = url
    anchor.download = `${safeFilePart(comparison.comparison_name)}-comparison.csv`
    window.document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
    toast.success('Comparison exported', `${comparison.changes.length} change rows downloaded.`)
  }

  useEffect(() => {
    if (!filteredChanges.length || filteredChanges.some((item) => item.index === selectedIndex)) return
    const first = filteredChanges[0]
    setSelectedIndex(first.index)
    const left = firstPage(first.change, 'current')
    const right = firstPage(first.change, 'comparison')
    setCurrentPage(left)
    setComparisonPage(right)
    currentViewer.current?.goToPage(left)
    compareViewer.current?.goToPage(right)
  }, [filteredChanges, selectedIndex])

  const labelChange = (change: ComparisonChange) => {
    if (change.kind === 'added') return 'Added'
    if (change.kind === 'removed') return 'Removed'
    return 'Changed'
  }

  return (
    <AnimatePresence>
      {open && (
        <div
          ref={dialogRef}
          tabIndex={-1}
          className={presentation === 'page'
            ? 'fixed inset-x-0 bottom-0 top-14 z-[120] flex items-stretch outline-none'
            : 'fixed inset-0 z-[119] flex items-center justify-center p-2 outline-none sm:p-4'}
          role={presentation === 'modal' ? 'dialog' : 'region'}
          aria-modal={presentation === 'modal' ? true : undefined}
          aria-label={presentation === 'modal' ? 'Compare two PDFs' : 'Compare two PDFs workflow'}
        >
          {presentation === 'modal' && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-overlay/65 backdrop-blur-[2px]"
              onClick={onClose}
            />
          )}
          <motion.section
            initial={{ opacity: 0, y: presentation === 'page' ? 0 : 12, scale: presentation === 'page' ? 1 : 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: presentation === 'page' ? 0 : 8, scale: presentation === 'page' ? 1 : 0.99 }}
            transition={{ duration: 0.18 }}
            className={presentation === 'page'
              ? 'relative flex h-full max-h-none w-full max-w-none flex-col overflow-hidden bg-paper-0'
              : 'relative flex h-[96dvh] max-h-[1100px] w-full max-w-[1500px] flex-col overflow-hidden rounded-xl border border-rule-2 bg-paper-0 shadow-float'}
          >
            <header className="flex shrink-0 items-start justify-between gap-3 border-b border-rule-1 px-4 py-3 sm:px-5">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-7 w-7 items-center justify-center rounded-md border border-signal-200 bg-signal-50 text-signal-700">
                  <GitCompareArrows size={14} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-[14px] font-semibold text-ink-0">Compare documents</h2>
                  <p className="mt-0.5 truncate text-[11px] text-ink-3">
                    Primary: {doc?.name ?? 'no active PDF'}{comparison ? ` · Comparing: ${comparison.comparison_name}` : ' · add a second PDF or version'}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {comparison && comparison.changes.length > 0 && (
                  <Button size="sm" variant="secondary" onClick={exportChanges} leading={<Download size={12} />} aria-label="Export all comparison changes as CSV">
                    <span className="hidden sm:inline">Export CSV</span>
                  </Button>
                )}
                {presentation === 'modal' && (
                  <button type="button" onClick={onClose} aria-label="Close comparison" className="rounded p-1.5 text-ink-3 hover:bg-paper-2 hover:text-ink-0">
                    <X size={14} />
                  </button>
                )}
              </div>
            </header>

            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-rule-1 bg-paper-1 px-4 py-2.5 sm:px-5">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md border border-rule-2 bg-paper-0 px-2.5 py-1.5 text-[11px] text-ink-2 hover:border-signal-200 sm:max-w-[420px]">
                <FileUp size={12} className="shrink-0 text-signal-600" />
                <span className="truncate">{file?.name ?? 'Choose a second PDF…'}</span>
                <input type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setError('') }} />
              </label>
              <Button size="sm" variant="primary" disabled={!file || loading || !doc} onClick={() => void compare()} leading={loading ? <LoaderCircle size={12} className="animate-spin" /> : <ArrowDownUp size={12} />}>
                {loading ? 'Comparing…' : comparison ? 'Compare another version' : 'Compare PDFs'}
              </Button>
              <p className="w-full text-[10px] leading-relaxed text-ink-4 sm:w-auto sm:flex-1">The primary PDF and its index stay intact. Comparison reads local PDF text layers; scanned image-only text is not OCRed.</p>
            </div>

            {error && <p role="alert" className="shrink-0 border-b border-rose-line bg-rose-soft px-4 py-2 text-[11px] text-rose-ink">{error}</p>}

            {!comparison ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-5 text-center">
                <FileDiff size={28} className="text-ink-4" />
                <p className="mt-3 text-[13px] font-semibold text-ink-0">Choose a PDF to compare</p>
                <p className="mt-1 max-w-md text-[11.5px] leading-relaxed text-ink-3">DocuLens will show added, removed, and changed text blocks, cite pages in both files, and open the relevant pages side by side.</p>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="max-h-[30vh] shrink-0 overflow-y-auto border-b border-rule-1 bg-paper-0 px-3 py-2 sm:px-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono text-[10px] uppercase tracking-[0.11em] text-ink-4">
                      {comparison.change_count} change{comparison.change_count === 1 ? '' : 's'} · click a block to inspect both cited pages
                    </p>
                    {comparison.warnings.length > 0 && <p className="text-[10px] text-amber-ink">Text-layer limitations apply</p>}
                  </div>
                  {comparison.warnings.map((warning) => (
                    <p key={warning} className="mb-1 rounded border border-amber-line bg-amber-soft px-2 py-1 text-[10px] leading-relaxed text-amber-ink">{warning}</p>
                  ))}
                  {comparison.changes.length > 0 && (
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter comparison changes">
                        <Filter size={11} className="mr-0.5 text-ink-4" />
                        {([
                          ['all', 'All'],
                          ['changed', 'Changed'],
                          ['added', 'Added'],
                          ['removed', 'Removed'],
                        ] as Array<[ChangeFilter, string]>).map(([kind, label]) => (
                          <button
                            key={kind}
                            type="button"
                            aria-pressed={changeFilter === kind}
                            onClick={() => setChangeFilter(kind)}
                            className={`rounded border px-2 py-1 font-mono text-[9.5px] transition-colors ${changeFilter === kind ? 'border-signal-300 bg-signal-50 text-signal-700' : 'border-rule-1 bg-paper-0 text-ink-3 hover:border-rule-2 hover:text-ink-0'}`}
                          >
                            {label} · {filterCounts[kind]}
                          </button>
                        ))}
                      </div>
                      <label className="flex min-w-[150px] flex-1 items-center gap-1.5 rounded border border-rule-1 bg-paper-0 px-2 py-1 sm:max-w-[300px]">
                        <Search size={11} className="shrink-0 text-ink-4" />
                        <input
                          value={filterQuery}
                          onChange={(event) => setFilterQuery(event.target.value)}
                          placeholder="Search changed text or page…"
                          aria-label="Search comparison changes"
                          className="min-w-0 flex-1 bg-transparent text-[10.5px] text-ink-1 placeholder:text-ink-4 focus:outline-none"
                        />
                        {filterQuery && <button type="button" onClick={() => setFilterQuery('')} aria-label="Clear comparison search" className="text-ink-4 hover:text-ink-0"><X size={10} /></button>}
                      </label>
                    </div>
                  )}
                  {comparison.changes.length === 0 ? (
                    <div className="rounded-md border border-rule-1 bg-paper-1 p-3 text-[11px] text-ink-3">
                      No text differences were found in readable text. This does not verify image-only or scanned content.
                    </div>
                  ) : filteredChanges.length === 0 ? (
                    <div className="rounded-md border border-dashed border-rule-2 bg-paper-1 p-3 text-center text-[10.5px] text-ink-4">
                      No changes match this filter. Try another type or clear the search.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {filteredChanges.map(({ change, index }) => (
                        <button
                          key={`${change.kind}-${index}`}
                          type="button"
                          onClick={() => selectChange(index)}
                          aria-pressed={selectedIndex === index}
                          className={`w-full rounded-md border px-2.5 py-2 text-left transition-colors ${selectedIndex === index ? 'border-signal-300 bg-signal-50/70' : 'border-rule-1 bg-paper-0 hover:border-signal-200'}`}
                        >
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className={`rounded px-1.5 py-0.5 font-mono text-[9px] uppercase ${change.kind === 'added' ? 'bg-emerald-50 text-emerald-700' : change.kind === 'removed' ? 'bg-rose-soft text-rose-ink' : 'bg-amber-soft text-amber-ink'}`}>{labelChange(change)}</span>
                            <span className="font-mono text-[9.5px] text-ink-4">{doc?.name}: {change.current_pages.length ? `p. ${change.current_pages.join(', ')}` : 'no matching source text'}</span>
                            <span className="font-mono text-[9.5px] text-ink-4">{comparison.comparison_name}: {change.comparison_pages.length ? `p. ${change.comparison_pages.join(', ')}` : 'no matching source text'}</span>
                          </span>
                          <span className="mt-1.5 grid gap-1 text-[10.5px] leading-snug sm:grid-cols-2 sm:gap-3">
                            <span className="text-rose-ink">{change.before || '—'}</span>
                            <span className="text-emerald-ink">{change.after || '—'}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-2 gap-px bg-rule-1 lg:grid-cols-2 lg:grid-rows-1">
                  <section className="flex min-h-0 flex-col bg-paper-2" aria-label="Primary document page">
                    <div className="flex h-7 shrink-0 items-center justify-between bg-paper-0 px-2.5 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
                      <span className="truncate">Primary · {doc?.name ?? comparison.current_name}</span>
                      <span>p. {currentPage}</span>
                    </div>
                    <PdfViewer ref={currentViewer} source="/api/document" page={currentPage} onPageChange={setCurrentPage} compact className="min-h-0 flex-1" />
                  </section>
                  <section className="flex min-h-0 flex-col bg-paper-2" aria-label="Comparison document page">
                    <div className="flex h-7 shrink-0 items-center justify-between bg-paper-0 px-2.5 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
                      <span className="truncate">Comparison · {comparison.comparison_name}</span>
                      <span>p. {comparisonPage}</span>
                    </div>
                    <PdfViewer
                      key={comparison.comparison_id}
                      ref={compareViewer}
                      source={`/api/comparison-document?v=${comparison.comparison_id}`}
                      page={comparisonPage}
                      onPageChange={setComparisonPage}
                      compact
                      className="min-h-0 flex-1"
                    />
                  </section>
                </div>
              </div>
            )}
          </motion.section>
        </div>
      )}
    </AnimatePresence>
  )
}
