import { motion } from 'framer-motion'
import {
  Bookmark,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  Eye,
  FileText,
  Gauge,
  Info,
  Layers,
  PanelRightClose,
  StickyNote,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { cn } from '../../lib/cn'
import type { DocumentAnnotation } from '../../lib/documentAnnotations'
import type { Capabilities, DocumentInfo, RetrievedChunk } from '../../lib/types'
import { useApp } from '../../store/app'
import { toast } from '../../store/toasts'
import { Badge, Button } from '../ui/Button'
import { Tooltip } from '../ui/Tooltip'

type Tab = 'structure' | 'context' | 'notes' | 'pipeline'

type AnnotationActions = {
  entries: DocumentAnnotation[]
  storageWarning: string
  toggleBookmark: (page: number) => boolean
  addNote: (page: number, text: string) => boolean
  updateNote: (id: string, text: string) => void
  remove: (id: string) => void
}

function StructureTab({
  document: doc,
  onJump,
  currentPage,
}: {
  document: DocumentInfo
  onJump: (page: number) => void
  currentPage: number
}) {
  const pages = useMemo(() => {
    if (doc.pages_detail?.length) return doc.pages_detail
    return Array.from({ length: doc.pages }, (_, i) => ({
      page: i + 1,
      visual: doc.visual_pages.includes(i + 1),
      images: 0,
      drawings: 0,
      chars: 0,
      has_caption: false,
      error: null,
    }))
  }, [doc])

  return (
    <div className="p-2">
      <div className="grid grid-cols-3 gap-1.5 px-1 pb-2">
        {[
          ['Pages', doc.pages],
          ['Chunks', doc.chunks],
          ['Visual', doc.visual_pages.length],
        ].map(([label, value]) => (
          <div key={label} className="rounded-md border border-rule-1 bg-paper-0 px-2 py-1.5">
            <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">{label}</p>
            <p className="mt-0.5 font-mono text-[13px] font-medium text-ink-1">{value}</p>
          </div>
        ))}
      </div>

      <ul className="space-y-0.5">
        {pages.map((page) => {
          const active = page.page === currentPage
          return (
            <li key={page.page}>
              <button
                type="button"
                onClick={() => onJump(page.page)}
                className={cn(
                  'group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors',
                  active ? 'bg-signal-50' : 'hover:bg-paper-2',
                )}
              >
                <span
                  className={cn(
                    'flex h-6 w-5 shrink-0 items-center justify-center rounded border font-mono text-[10px]',
                    active
                      ? 'border-signal-200 bg-paper-0 text-signal-700'
                      : 'border-rule-1 bg-paper-0 text-ink-3',
                  )}
                >
                  {page.page}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    {page.visual ? (
                      <Eye size={10} className="text-diagram-500" />
                    ) : (
                      <FileText size={10} className="text-ink-4" />
                    )}
                    <span
                      className={cn(
                        'truncate text-[11.5px] font-medium',
                        active ? 'text-signal-700' : 'text-ink-1',
                      )}
                    >
                      {page.visual ? 'Visual page' : 'Text page'}
                    </span>
                    {page.has_caption && (
                      <span className="rounded bg-diagram-50 px-1 font-mono text-[8.5px] uppercase tracking-[0.06em] text-diagram-600">
                        described
                      </span>
                    )}
                    {page.error && (
                      <TriangleAlert
                        size={9}
                        className="text-amber-ink"
                        aria-label={`Visual analysis ${page.error.replaceAll('_', ' ')}`}
                      />
                    )}
                  </span>
                  <span className="mt-0.5 flex items-center gap-2 font-mono text-[9px] text-ink-4">
                    {page.chars > 0 && <span>{page.chars} chars</span>}
                    {page.images > 0 && <span>{page.images} img</span>}
                    {page.drawings > 0 && <span>{page.drawings} vec</span>}
                    {!page.visual && page.chars === 0 && <span>no text layer</span>}
                  </span>
                </span>
                <ChevronRight
                  size={11}
                  className="shrink-0 text-ink-4 opacity-0 transition-opacity group-hover:opacity-100"
                />
              </button>
            </li>
          )
        })}
      </ul>

      {doc.warnings.length > 0 && (
        <div className="mt-2 rounded-md border border-amber-line bg-amber-soft p-2">
          <p className="flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.1em] text-amber-ink">
            <TriangleAlert size={9} /> pipeline notes
          </p>
          <ul className="mt-1 space-y-1">
            {doc.warnings.map((w) => (
              <li key={w} className="text-[10.5px] leading-relaxed text-amber-ink">
                {w}
              </li>
            ))}
          </ul>
        </div>
      )}

      <dl className="mt-2 space-y-1 rounded-md border border-rule-1 bg-paper-0 p-2 text-[10px]">
        {[
          ['Parser', doc.parser],
          ['Vision model', doc.vision_model ?? 'not configured'],
          ['Indexed in', `${doc.upload_seconds}s`],
        ].map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-2">
            <dt className="text-ink-4">{k}</dt>
            <dd className="truncate font-mono text-ink-2">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function ContextTab({ onJump }: { onJump: (page: number) => void }) {
  const messages = useApp((s) => s.messages)
  const setSourcePage = useApp((s) => s.setSourcePage)
  const sourcePage = useApp((s) => s.sourcePage)

  const lastWithChunks = [...messages].reverse().find((m) => m.chunks && m.chunks.length)
  const chunks: RetrievedChunk[] = lastWithChunks?.chunks ?? []

  if (!chunks.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 py-10 text-center">
        <CircleDashed size={18} className="text-ink-4" />
        <p className="text-[12px] font-medium text-ink-1">No retrieval yet</p>
        <p className="text-[11px] leading-relaxed text-ink-3">
          Ask a question and the six chunks that grounded the answer appear here, with their page
          numbers and exact retrieved text.
        </p>
      </div>
    )
  }

  return (
    <div className="p-2">
      <p className="px-1 pb-2 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
        last answer · hybrid top-{chunks.length}
      </p>
      <ul className="space-y-1.5">
        {chunks.map((chunk, index) => {
          const active = chunk.page != null && chunk.page === sourcePage
          return (
            <li key={index}>
              <button
                type="button"
                onClick={() => {
                  if (chunk.page) {
                    setSourcePage(chunk.page)
                    onJump(chunk.page)
                  }
                }}
                className={cn(
                  'w-full rounded-md border p-2 text-left transition-colors',
                  active
                    ? 'border-signal-200 bg-signal-50'
                    : 'border-rule-1 bg-paper-0 hover:border-rule-2',
                )}
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[9.5px] text-ink-4">#{index + 1}</span>
                  {chunk.page ? (
                    <span className="rounded bg-paper-2 px-1 font-mono text-[9.5px] text-ink-2">
                      p.{chunk.page}
                    </span>
                  ) : (
                    <span className="font-mono text-[9.5px] text-ink-4">unattributed</span>
                  )}
                  {chunk.visual && (
                    <span className="flex items-center gap-0.5 rounded bg-diagram-50 px-1 font-mono text-[8.5px] uppercase text-diagram-600">
                      <Eye size={8} /> visual
                    </span>
                  )}
                </div>
                <p className="mt-1 line-clamp-4 whitespace-pre-wrap font-mono text-[10px] leading-relaxed text-ink-2">
                  {chunk.text.replace(/\[VISUAL ANALYSIS OF PAGE \d+\]/g, '').slice(0, 260)}
                  {chunk.text.length > 260 ? '…' : ''}
                </p>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function NotesTab({
  annotations,
  currentPage,
  onJump,
}: {
  annotations: AnnotationActions
  currentPage: number
  onJump: (page: number) => void
}) {
  const [draft, setDraft] = useState('')
  const entries = annotations.entries

  const saveNote = () => {
    if (!annotations.addNote(currentPage, draft)) return
    setDraft('')
    toast.success('Page note saved', `Your note is attached to page ${currentPage} on this browser.`)
  }

  const toggleBookmark = () => {
    const saved = annotations.toggleBookmark(currentPage)
    toast[saved ? 'success' : 'info'](
      saved ? 'Page bookmarked' : 'Bookmark removed',
      `Page ${currentPage} · saved in this browser only.`,
    )
  }

  return (
    <div className="space-y-3 p-3">
      <section className="rounded-lg border border-rule-1 bg-paper-0 p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="label-mono">Current page · {currentPage}</p>
            <p className="mt-1 text-[10.5px] text-ink-4">Save a bookmark or a working note in this browser.</p>
          </div>
          <Button size="sm" variant="secondary" onClick={toggleBookmark} leading={<Bookmark size={11} />}>
            {entries.some((entry) => entry.kind === 'bookmark' && entry.page === currentPage) ? 'Unsave' : 'Bookmark'}
          </Button>
        </div>
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value.slice(0, 2_000))}
          rows={3}
          maxLength={2_000}
          placeholder={`Add a note about page ${currentPage}…`}
          aria-label={`Add a note for page ${currentPage}`}
          className="mt-3 w-full resize-y rounded-md border border-rule-2 bg-paper-0 px-2.5 py-2 text-[11.5px] leading-relaxed text-ink-1 placeholder:text-ink-4 focus:border-signal-400 focus:outline-none"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="font-mono text-[9px] text-ink-4">{draft.length}/2,000</span>
          <Button size="sm" variant="primary" onClick={saveNote} disabled={!draft.trim()} leading={<StickyNote size={11} />}>
            Save note
          </Button>
        </div>
      </section>

      <div className="flex items-center justify-between px-0.5">
        <p className="label-mono">Saved references</p>
        <span className="font-mono text-[9.5px] text-ink-4">{entries.length}</span>
      </div>
      <p className="rounded-md border border-rule-1 bg-paper-0 px-2.5 py-2 text-[10.5px] leading-relaxed text-ink-3">
        Bookmarks and notes stay in this browser and are not uploaded. They are tied to this indexed PDF version; browser storage is not encrypted.
      </p>
      {annotations.storageWarning && (
        <p role="status" className="rounded-md border border-amber-line bg-amber-soft px-2.5 py-2 text-[10.5px] leading-relaxed text-amber-ink">
          {annotations.storageWarning}
        </p>
      )}

      {entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-rule-2 px-4 py-7 text-center">
          <Bookmark size={17} className="mx-auto text-ink-4" />
          <p className="mt-2 text-[11.5px] font-medium text-ink-1">No saved references yet</p>
          <p className="mt-1 text-[10.5px] leading-relaxed text-ink-4">Bookmark pages you want to revisit or keep a note alongside your research.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {entries.map((entry) => (
            <li key={entry.id} className="rounded-md border border-rule-1 bg-paper-0 p-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onJump(entry.page)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-1 py-1 text-left text-[10.5px] font-medium text-ink-1 hover:bg-paper-2"
                  aria-label={`Open page ${entry.page}`}
                >
                  {entry.kind === 'bookmark' ? <Bookmark size={11} className="shrink-0 text-signal-600" /> : <StickyNote size={11} className="shrink-0 text-diagram-600" />}
                  <span>Page {entry.page}</span>
                  <span className="truncate font-normal text-ink-4">· {entry.kind === 'bookmark' ? 'bookmark' : 'note'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => annotations.remove(entry.id)}
                  className="rounded p-1 text-ink-4 hover:bg-rose-soft hover:text-rose-ink"
                  aria-label={`Remove ${entry.kind} on page ${entry.page}`}
                  title="Remove saved reference"
                >
                  <Trash2 size={11} />
                </button>
              </div>
              {entry.kind === 'note' && (
                <textarea
                  value={entry.text}
                  onChange={(event) => annotations.updateNote(entry.id, event.target.value)}
                  rows={Math.min(5, Math.max(2, Math.ceil(entry.text.length / 60)))}
                  maxLength={2_000}
                  aria-label={`Edit note for page ${entry.page}`}
                  className="mt-1.5 w-full resize-y rounded border border-rule-1 bg-paper-1 px-2 py-1.5 text-[10.5px] leading-relaxed text-ink-2 focus:border-signal-300 focus:outline-none"
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function PipelineTab({ capabilities }: { capabilities: Capabilities | null }) {
  if (!capabilities) return null
  const rows: Array<{ label: string; value: string; ok?: boolean }> = [
    { label: 'Mode', value: capabilities.mode === 'full' ? 'full pipeline' : 'demo fallback', ok: capabilities.mode === 'full' },
    { label: 'LlamaParse', value: capabilities.llamaparse ? 'configured' : 'PyMuPDF text fallback', ok: capabilities.llamaparse },
    { label: 'Vision', value: capabilities.vision ? capabilities.models.vision : 'disabled (no key)', ok: capabilities.vision },
    { label: 'Answers', value: capabilities.llm_answers ? capabilities.models.answer : 'extractive fallback', ok: capabilities.llm_answers },
    { label: 'Embeddings', value: capabilities.models.embeddings, ok: true },
    { label: 'Chunk size', value: String(capabilities.retrieval_config.chunk_size), ok: true },
    { label: 'Chunk overlap', value: String(capabilities.retrieval_config.chunk_overlap), ok: true },
    { label: 'Top-k', value: String(capabilities.retrieval_config.k), ok: true },
    {
      label: 'Weights',
      value: `FAISS ${capabilities.retrieval_config.weights.faiss} · BM25 ${capabilities.retrieval_config.weights.bm25}`,
      ok: true,
    },
  ]

  return (
    <div className="p-3">
      <p className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
        <Gauge size={10} /> live configuration
      </p>
      <dl className="mt-2 divide-y divide-rule-1 rounded-md border border-rule-1 bg-paper-0">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
            <dt className="text-[11px] text-ink-3">{row.label}</dt>
            <dd className="flex min-w-0 items-center gap-1">
              {row.ok ? (
                <CheckCircle2 size={10} className="shrink-0 text-diagram-500" />
              ) : (
                <TriangleAlert size={10} className="shrink-0 text-amber-ink" />
              )}
              <span className="truncate font-mono text-[10px] text-ink-1">{row.value}</span>
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-2 flex items-start gap-1.5 rounded-md border border-rule-1 bg-paper-1 p-2">
        <Info size={11} className="mt-0.5 shrink-0 text-ink-4" />
        <p className="text-[10.5px] leading-relaxed text-ink-3">
          These values come from the running server. When a service is not configured the UI says so
          and labels the answer it returns.
        </p>
      </div>
    </div>
  )
}

export function SourcesPanel({
  document: doc,
  capabilities,
  annotations,
  currentPage,
  onJump,
  onClose,
  className,
}: {
  document: DocumentInfo
  capabilities: Capabilities | null
  annotations: AnnotationActions
  currentPage: number
  onJump: (page: number) => void
  onClose?: () => void
  className?: string
}) {
  const [tab, setTab] = useState<Tab>('structure')
  const messages = useApp((s) => s.messages)
  const chunkCount = useMemo(
    () => messages.reduce((acc, m) => acc + (m.chunks?.length ?? 0), 0),
    [messages],
  )

  const tabs: Array<{ id: Tab; label: string; icon: typeof Layers; badge?: number }> = [
    { id: 'structure', label: 'Document', icon: Layers },
    { id: 'context', label: 'Context', icon: FileText, badge: chunkCount || undefined },
    { id: 'notes', label: 'Notes', icon: Bookmark, badge: annotations.entries.length || undefined },
    { id: 'pipeline', label: 'Pipeline', icon: Gauge },
  ]

  return (
    <aside style={{ containerType: 'inline-size' }} className={cn('doculens-inspector flex h-full min-h-0 flex-col border-l border-rule-1 bg-paper-1', className)}>
      <header className="flex h-11 shrink-0 items-center gap-1 border-b border-rule-1 px-2">
        <div className="flex min-w-0 flex-1 items-center gap-0.5" role="tablist" aria-label="Inspector sections">
          {tabs.map((t) => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-label={t.label}
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  'doculens-inspector-tab flex items-center gap-1.5 rounded px-2 py-1 text-[11.5px] font-medium transition-colors',
                  tab === t.id ? 'bg-paper-0 text-ink-0 shadow-raise' : 'text-ink-3 hover:text-ink-0',
                )}
              >
                <Icon size={11} />
                <span className="doculens-inspector-tab-label">{t.label}</span>
                {t.badge ? (
                  <span className="rounded bg-signal-100 px-1 font-mono text-[9px] text-signal-700">{t.badge}</span>
                ) : null}
              </button>
            )
          })}
        </div>
        {onClose && (
          <Tooltip label="Hide inspector" side="left">
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1.5 text-ink-3 transition-colors hover:bg-ink-0/[0.05] hover:text-ink-0"
              aria-label="Hide inspector"
            >
              <PanelRightClose size={13} />
            </button>
          </Tooltip>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <motion.div key={tab} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
          {tab === 'structure' && <StructureTab document={doc} onJump={onJump} currentPage={currentPage} />}
          {tab === 'context' && <ContextTab onJump={onJump} />}
          {tab === 'notes' && <NotesTab annotations={annotations} currentPage={currentPage} onJump={onJump} />}
          {tab === 'pipeline' && <PipelineTab capabilities={capabilities} />}
        </motion.div>
      </div>

      <footer className="shrink-0 border-t border-rule-1 px-3 py-2">
        <div className="flex items-center justify-between">
          <Badge tone={capabilities?.mode === 'full' ? 'diagram' : 'amber'} dot>
            {capabilities?.mode === 'full' ? 'full pipeline' : 'demo fallback'}
          </Badge>
          <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">session · 1 doc</span>
        </div>
      </footer>
    </aside>
  )
}
