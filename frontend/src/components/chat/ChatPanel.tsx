import { motion } from 'framer-motion'
import {
  ArrowUp,
  Bot,
  CornerDownLeft,
  Eye,
  RefreshCw,
  Quote,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
  User,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '../../lib/cn'
import type { DocumentInfo } from '../../lib/types'
import { useApp } from '../../store/app'
import { Badge, Button, Kbd } from '../ui/Button'
import { CopyButton } from '../ui/CopyButton'
import { Tooltip } from '../ui/Tooltip'
import { Markdown } from './Markdown'
import { SourceChip } from './SourceChip'

const SUGGESTIONS_BY_DOC: Record<string, string[]> = {
  default: [
    'Summarise this document in five bullet points.',
    'Which figures or charts appear, and what do they show?',
    'List every table with its key numbers.',
    'What does the document say about risks or limitations?',
  ],
}

function buildSuggestions(doc: DocumentInfo | null): string[] {
  if (!doc) return SUGGESTIONS_BY_DOC.default
  const out: string[] = []
  if (doc.visual_pages.length) {
    out.push(`Describe the visual elements indexed on page ${doc.visual_pages[0]}.`)
    if (doc.visual_pages[1]) {
      out.push(`What labels, values, or relationships are described on page ${doc.visual_pages[1]}?`)
    }
  }
  out.push('Summarise this document in five bullet points.')
  out.push('List key figures or tables with their cited pages.')
  out.push('What risks or limitations are explicitly mentioned?')
  return out.slice(0, 4)
}

function EmptyState({
  suggestions,
  onPick,
  document: doc,
}: {
  suggestions: string[]
  onPick: (value: string) => void
  document: DocumentInfo | null
}) {
  return (
    <div className="flex h-full flex-col justify-center px-5 py-8">
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-md border border-signal-200 bg-signal-50 text-signal-600">
          <Sparkles size={13} />
        </span>
        <div>
          <p className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink-0">Ask this document</p>
          <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">Page-grounded research</p>
        </div>
      </div>
      <p className="mt-3 max-w-prose text-[12.5px] leading-relaxed text-ink-2">
        Ask about prose, tables, charts, or diagrams. Answers use this document’s indexed evidence,
        cite source IDs, and open the supporting page when you inspect a citation.
      </p>
      {doc && (
        <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[9px] uppercase tracking-[0.08em] text-ink-4">
          <span className="rounded-full border border-rule-1 bg-paper-1 px-2 py-1">{doc.pages} pages</span>
          <span className="rounded-full border border-rule-1 bg-paper-1 px-2 py-1">{doc.chunks} indexed passages</span>
          <span className="rounded-full border border-rule-1 bg-paper-1 px-2 py-1">{doc.visual_pages.length} visual pages</span>
        </div>
      )}

      <p className="mt-6 label-mono">Start with a question</p>
      <div className="mt-2 space-y-1.5">
        {suggestions.map((s, i) => (
          <motion.button
            key={s}
            type="button"
            onClick={() => onPick(s)}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.04 * i, duration: 0.3 }}
            className="group flex w-full items-center gap-2 rounded-lg border border-rule-1 bg-paper-0 px-3 py-2.5 text-left transition-all hover:-translate-y-px hover:border-rule-2 hover:shadow-raise"
          >
            <span className="font-mono text-[9.5px] text-ink-4">{String(i + 1).padStart(2, '0')}</span>
            <span className="flex-1 text-[12.5px] leading-snug text-ink-1">{s}</span>
            <ArrowUp
              size={12}
              className="shrink-0 rotate-45 text-ink-4 transition-transform group-hover:rotate-0 group-hover:text-signal-600"
            />
          </motion.button>
        ))}
      </div>

      {doc && doc.visual_pages.length > 0 && (
        <div className="mt-5 rounded-lg border border-diagram-100 bg-diagram-50/60 p-3">
          <p className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.1em] text-diagram-600">
            <Eye size={10} /> visual pages detected
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {doc.visual_pages.map((p) => (
              <span
                key={p}
                className="rounded border border-diagram-100 bg-paper-0 px-1.5 py-0.5 font-mono text-[10px] text-diagram-600"
              >
                p.{p}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function TypingDots() {
  return (
    <div className="flex items-center gap-1.5 py-0.5" aria-label="Generating answer">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="h-1.5 w-1.5 rounded-full bg-signal-500"
          animate={{ opacity: [0.25, 1, 0.25], y: [0, -2, 0] }}
          transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.14 }}
        />
      ))}
      <span className="ml-1 font-mono text-[10px] uppercase tracking-[0.1em] text-ink-4">
        retrieving · composing
      </span>
    </div>
  )
}

export function ChatPanel({
  document: doc,
  onNavigateToSource,
}: {
  document: DocumentInfo | null
  onNavigateToSource?: (page: number, quote: string | null) => void
}) {
  const messages = useApp((s) => s.messages)
  const ask = useApp((s) => s.ask)
  const askPending = useApp((s) => s.askPending)
  const cancelAsk = useApp((s) => s.cancelAsk)
  const retryLast = useApp((s) => s.retryLast)
  const clearConversation = useApp((s) => s.clearConversation)
  const setSourceCitation = useApp((s) => s.setSourceCitation)
  const sourcePage = useApp((s) => s.sourcePage)
  const capabilities = useApp((s) => s.capabilities)

  const [value, setValue] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const pinnedToBottom = useRef(true)

  const suggestions = useMemo(() => buildSuggestions(doc), [doc])
  const navigateToSource = (page: number | null, quote: string | null) => {
    if (!page) return
    if (onNavigateToSource) onNavigateToSource(page, quote)
    else setSourceCitation(page, quote)
  }

  // Auto-scroll only when the user is already at the bottom.
  useEffect(() => {
    const node = scrollRef.current
    if (!node || !pinnedToBottom.current) return
    node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' })
  }, [messages])

  const onScroll = () => {
    const node = scrollRef.current
    if (!node) return
    pinnedToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 120
  }

  const grow = useCallback(() => {
    const node = textareaRef.current
    if (!node) return
    node.style.height = 'auto'
    node.style.height = `${Math.min(node.scrollHeight, 168)}px`
  }, [])

  const submit = (text?: string) => {
    const question = (text ?? value).trim()
    if (!question || askPending) return
    setValue('')
    pinnedToBottom.current = true
    window.setTimeout(grow, 0)
    void ask(question)
  }

  // Panel-level shortcut: focus the composer with "/"
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const editing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      if (event.key === '/' && !editing) {
        event.preventDefault()
        textareaRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  const demoMode = capabilities?.mode === 'demo'

  return (
    <div className="flex h-full min-h-0 flex-col bg-paper-0">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-rule-1 px-3">
        <Bot size={14} className="text-signal-600" />
        <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-ink-0">Ask documents</h2>
        {demoMode && (
          <span className="ml-1 hidden sm:block">
            <Badge tone="amber">demo fallback</Badge>
          </span>
        )}
        <div className="ml-auto flex items-center gap-0.5">
          {messages.length > 0 && (
            <Tooltip label="Clear conversation">
              <button
                type="button"
                onClick={clearConversation}
                className="rounded p-1.5 text-ink-3 transition-colors hover:bg-ink-0/[0.05] hover:text-rose-ink"
                aria-label="Clear conversation"
              >
                <Trash2 size={13} />
              </button>
            </Tooltip>
          )}
        </div>
      </header>

      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
        {messages.length === 0 ? (
          <EmptyState suggestions={suggestions} onPick={(s) => submit(s)} document={doc} />
        ) : (
          <div className="mx-auto flex max-w-[720px] flex-col gap-5 px-4 py-5">
            {messages.map((message) => {
              if (message.role === 'user') {
                return (
                  <motion.div
                    key={message.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22 }}
                    className="flex justify-end"
                  >
                    <div className="flex max-w-[88%] items-start gap-2">
                      <div className="rounded-xl rounded-tr-sm border border-rule-2 bg-paper-2 px-3.5 py-2.5">
                        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink-0">{message.content}</p>
                      </div>
                      <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-rule-2 bg-paper-0 text-ink-3">
                        <User size={10} />
                      </span>
                    </div>
                  </motion.div>
                )
              }

              return (
                <motion.article
                  key={message.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.26 }}
                  className="group"
                >
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-action text-white">
                      <Sparkles size={10} />
                    </span>
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-4">
                      DocuLens
                    </span>
                    {message.mode === 'demo' && (
                      <Badge tone="amber">offline extract</Badge>
                    )}
                    {message.mode === 'llm' && message.model && (
                      <span className="hidden font-mono text-[9.5px] text-ink-4 sm:inline">{message.model}</span>
                    )}
                    {typeof message.elapsed === 'number' && (
                      <span className="ml-auto font-mono text-[9.5px] text-ink-4">{message.elapsed}s</span>
                    )}
                  </div>

                  <div className="rounded-xl border border-rule-1 bg-paper-0 p-3.5 shadow-raise">
                    {message.pending ? (
                      <TypingDots />
                    ) : message.error ? (
                      <div className="flex items-start gap-2.5">
                        <TriangleAlert size={14} className="mt-0.5 shrink-0 text-rose-ink" />
                        <div className="min-w-0">
                          <p className="text-[12.5px] font-medium text-rose-ink">Answer generation failed</p>
                          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-2">{message.error}</p>
                          <Button
                            size="sm"
                            variant="secondary"
                            className="mt-2"
                            onClick={retryLast}
                            leading={<RefreshCw size={11} />}
                          >
                            Retry
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <Markdown
                          onCitationClick={(sourceId) => {
                            const citation = message.citations?.find((item) => item.source_id === sourceId)
                            if (citation?.page) navigateToSource(citation.page, citation.quote)
                          }}
                        >
                          {message.content}
                        </Markdown>

                        {message.evidenceStatus === 'partial' && (
                          <div className="mt-3 rounded-md border border-amber-line bg-amber-soft px-2.5 py-2 text-[11px] leading-relaxed text-amber-ink">
                            Cited claims link to source evidence. Text marked <strong>[Unverified]</strong> did not have a valid supporting citation.
                          </div>
                        )}
                        {message.evidenceStatus === 'none' && message.chunks?.length ? (
                          <div className="mt-3 rounded-md border border-amber-line bg-amber-soft px-2.5 py-2 text-[11px] leading-relaxed text-amber-ink">
                            No valid claim-level citation was returned. Treat the answer as unverified and check the PDF pages below.
                          </div>
                        ) : null}

                        {message.citations && message.citations.length > 0 && (
                          <div className="mt-3 space-y-2 border-t border-rule-1 pt-2.5">
                            <p className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink-4">
                              <Quote size={10} /> evidence linked to claims
                            </p>
                            {message.citations.map((citation, index) => (
                              <button
                                key={`${message.id}-${citation.source_id}-${index}`}
                                type="button"
                                onClick={() => {
                                  navigateToSource(citation.page, citation.quote)
                                }}
                                className="block w-full rounded-md border border-rule-1 bg-paper-1 px-2.5 py-2 text-left transition-colors hover:border-signal-200 hover:bg-signal-50/40"
                                title={citation.page ? `Open page ${citation.page}` : 'Source page unavailable'}
                              >
                                <span className="flex items-center gap-1.5 font-mono text-[9.5px] text-signal-700">
                                  <span className="font-semibold">[{citation.source_id}]</span>
                                  <span>{citation.page ? `page ${citation.page}` : 'page unavailable'}</span>
                                  {citation.visual && <span className="text-amber-ink">· visual analysis, not a verbatim quote</span>}
                                </span>
                                {citation.claim && (
                                  <span className="mt-1 block text-[10.5px] font-medium leading-snug text-ink-1">
                                    {citation.claim}
                                  </span>
                                )}
                                <span className="mt-1 block border-l-2 border-signal-200 pl-2 text-[10.5px] leading-relaxed text-ink-2">
                                  {citation.quote ?? citation.excerpt}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}

                        {message.warnings && message.warnings.length > 0 && (
                          <div className="mt-3 rounded-md border border-amber-line bg-amber-soft px-2.5 py-2">
                            {message.warnings.map((w) => (
                              <p key={w} className="flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-ink">
                                <TriangleAlert size={10} className="mt-0.5 shrink-0" />
                                {w}
                              </p>
                            ))}
                          </div>
                        )}

                        {message.chunks && message.chunks.length > 0 && (
                          <div className="mt-3 border-t border-rule-1 pt-2.5">
                            <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-ink-4">
                              retrieved context · {message.chunks.length} chunks
                            </p>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {message.chunks.map((chunk, i) => (
                                <SourceChip
                                  key={`${message.id}-${i}`}
                                  chunk={chunk}
                                  active={chunk.page != null && chunk.page === sourcePage}
                                  onClick={() => navigateToSource(chunk.page, null)}
                                />
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {!message.pending && !message.error && message.content && (
                    <div className="mt-1 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <CopyButton value={message.content} label="Copy answer" />
                    </div>
                  )}
                </motion.article>
              )
            })}
            <div className="h-2" />
          </div>
        )}
      </div>

      {/* composer */}
      <div className="shrink-0 border-t border-rule-1 bg-paper-0 p-2.5">
        <div
          className={cn(
            'relative rounded-xl border bg-paper-0 transition-all',
            'border-rule-2 focus-within:border-signal-400 focus-within:shadow-[0_0_0_3px_var(--color-signal-50)]',
          )}
        >
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => {
              setValue(e.target.value)
              grow()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
            rows={1}
            disabled={!doc}
            placeholder={doc ? 'Ask about the text, a table, a chart…' : 'Load a document to start asking'}
            className="w-full resize-none bg-transparent px-3.5 py-3 pr-[92px] text-[13px] leading-relaxed text-ink-0 placeholder:text-ink-4 focus:outline-none disabled:cursor-not-allowed"
            aria-label="Ask a question about the document"
          />
          <div className="absolute bottom-2 right-2 flex items-center gap-1">
            {askPending ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={cancelAsk}
                leading={<Square size={10} />}
                aria-label="Stop generating"
              >
                Stop
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={() => submit()}
                disabled={!value.trim() || !doc}
                aria-label="Send question"
                leading={<ArrowUp size={13} />}
              >
                Ask
              </Button>
            )}
          </div>
        </div>
        <div className="mt-1.5 flex items-center gap-3 px-1 text-[10px] text-ink-4">
          <span className="flex items-center gap-1">
            <Kbd>↵</Kbd> send
          </span>
          <span className="flex items-center gap-1">
            <Kbd>⇧</Kbd>
            <Kbd>↵</Kbd> newline
          </span>
          <span className="hidden items-center gap-1 sm:flex">
            <Kbd>/</Kbd> focus
          </span>
          <span className="ml-auto flex items-center gap-1 font-mono uppercase tracking-[0.08em]">
            <CornerDownLeft size={9} />
            {demoMode ? 'offline extract' : capabilities?.models.answer ?? 'grounded answers'}
          </span>
        </div>
      </div>
    </div>
  )
}
