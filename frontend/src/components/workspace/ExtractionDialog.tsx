import { AnimatePresence, motion } from 'framer-motion'
import { Download, FileSpreadsheet, LoaderCircle, Plus, Quote, RotateCcw, Save, Search, TableProperties, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useDialogFocus } from '../../hooks/useDialogFocus'
import * as api from '../../lib/api'
import { csvCell } from '../../lib/csv'
import type { DocumentInfo, ExtractionRow } from '../../lib/types'
import { toast } from '../../store/toasts'
import { Button } from '../ui/Button'

type ReviewRow = ExtractionRow & { id: string; included: boolean }

const PRESET_FIELDS = ['Dates', 'Names / parties', 'Metrics / results', 'Contract terms']
const TEMPLATE_STORAGE_KEY = 'doculens.extraction-templates.v1'
const MAX_TEMPLATES = 12

type SavedExtractionTemplate = { id: string; name: string; fields: string[] }

function readTemplates(): SavedExtractionTemplate[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(TEMPLATE_STORAGE_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((value): value is SavedExtractionTemplate => {
        if (!value || typeof value !== 'object') return false
        const item = value as Record<string, unknown>
        return typeof item.id === 'string'
          && typeof item.name === 'string'
          && item.name.trim().length > 0
          && Array.isArray(item.fields)
          && item.fields.length > 0
          && item.fields.length <= 10
          && item.fields.every((field) => typeof field === 'string' && field.trim().length > 0 && field.length <= 80)
      })
      .slice(0, MAX_TEMPLATES)
  } catch {
    return []
  }
}

function makeTemplateId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `template-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function safeBaseName(name: string): string {
  return name.replace(/\.pdf$/i, '').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 80) || 'document'
}

export function ExtractionDialog({
  open,
  onClose,
  document: doc,
  onOpenEvidence,
  presentation = 'modal',
}: {
  open: boolean
  onClose: () => void
  document: DocumentInfo | null
  onOpenEvidence: (page: number | null, quote: string | null) => void
  presentation?: 'modal' | 'page'
}) {
  const [fields, setFields] = useState<string[]>(PRESET_FIELDS)
  const [customField, setCustomField] = useState('')
  const [templates, setTemplates] = useState<SavedExtractionTemplate[]>([])
  const [templateName, setTemplateName] = useState('')
  const [selectedTemplateId, setSelectedTemplateId] = useState('')
  const [rows, setRows] = useState<ReviewRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const controllerRef = useRef<AbortController | null>(null)
  const dialogRef = useDialogFocus<HTMLDivElement>(open, onClose, true, presentation === 'modal')

  const selectedCount = useMemo(() => rows.filter((row) => row.included).length, [rows])

  useEffect(() => {
    setTemplates(readTemplates())
  }, [])

  useEffect(() => {
    if (!open) {
      controllerRef.current?.abort()
      setLoading(false)
    }
  }, [open])

  const toggleField = (field: string) => {
    setFields((current) =>
      current.includes(field) ? current.filter((item) => item !== field) : [...current, field].slice(0, 10),
    )
  }

  const addCustomField = () => {
    const label = customField.trim().slice(0, 80)
    if (!label) return
    if (fields.length >= 10) {
      toast.warning('Field limit reached', 'Choose up to ten fields for one extraction.')
      return
    }
    if (!fields.some((field) => field.toLowerCase() === label.toLowerCase())) {
      setFields((current) => [...current, label])
    }
    setCustomField('')
  }

  const persistTemplates = (next: SavedExtractionTemplate[]) => {
    setTemplates(next)
    try {
      window.localStorage.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(next))
      return true
    } catch {
      toast.warning('Template not saved', 'Browser storage is unavailable or full; this template will not persist after you leave.')
      return false
    }
  }

  const saveTemplate = () => {
    const name = templateName.trim().slice(0, 50)
    if (!name || fields.length === 0) return
    const existing = templates.find((template) => template.name.toLocaleLowerCase() === name.toLocaleLowerCase())
    const template: SavedExtractionTemplate = {
      id: existing?.id ?? makeTemplateId(),
      name,
      fields: [...fields],
    }
    const next = [template, ...templates.filter((item) => item.id !== template.id)].slice(0, MAX_TEMPLATES)
    const saved = persistTemplates(next)
    setSelectedTemplateId(template.id)
    setTemplateName('')
    if (saved) toast.success('Template saved', `“${name}” is ready to reuse in this browser.`)
  }

  const applyTemplate = () => {
    const template = templates.find((item) => item.id === selectedTemplateId)
    if (!template) return
    setFields([...new Set(template.fields)].slice(0, 10))
    setCustomField('')
    toast.info('Template applied', `${template.fields.length} field${template.fields.length === 1 ? '' : 's'} selected.`)
  }

  const removeTemplate = () => {
    if (!selectedTemplateId) return
    const next = templates.filter((item) => item.id !== selectedTemplateId)
    const removed = templates.find((item) => item.id === selectedTemplateId)
    persistTemplates(next)
    setSelectedTemplateId('')
    if (removed) toast.info('Template removed', `“${removed.name}” was removed from this browser.`)
  }

  const extract = async () => {
    if (!doc || loading || fields.length === 0) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setLoading(true)
    setError('')
    try {
      const response = await api.extractFields(fields, controller.signal)
      const found = (response.rows ?? []).map((row, index) => ({
        ...row,
        id: `${row.source_id}-${index}-${Date.now()}`,
        included: true,
      }))
      setRows(found)
      if (found.length) {
        toast.success('Extraction ready', `${found.length} candidate row${found.length === 1 ? '' : 's'} to review.`)
      } else {
        toast.info('No matching rows', 'Try another field or a more specific field label.')
      }
    } catch (reason) {
      if (controller.signal.aborted) return
      const message = reason instanceof Error ? reason.message : 'Extraction failed'
      setError(message)
      toast.error('Extraction failed', message)
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
        setLoading(false)
      }
    }
  }

  const exportCsv = () => {
    if (!doc) return
    const selected = rows.filter((row) => row.included)
    if (!selected.length) return
    const lines = [
      ['Field', 'Value', 'Page', 'Source ID', 'Evidence quote'].map(csvCell).join(','),
      ...selected.map((row) =>
        [row.field, row.value, row.page ?? '', row.source_id, row.quote].map(csvCell).join(','),
      ),
    ]
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = window.document.createElement('a')
    anchor.href = url
    anchor.download = `${safeBaseName(doc.name)}-extraction.csv`
    window.document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
    toast.success('CSV exported', `${selected.length} reviewed row${selected.length === 1 ? '' : 's'} downloaded.`)
  }

  const updateRow = (id: string, patch: Partial<ReviewRow>) => {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  return (
    <AnimatePresence>
      {open && (
        <div
          ref={dialogRef}
          tabIndex={-1}
          className={presentation === 'page'
            ? 'fixed inset-x-0 bottom-0 top-14 z-[120] flex items-stretch outline-none'
            : 'fixed inset-0 z-[118] flex items-center justify-center p-3 outline-none sm:p-5'}
          role={presentation === 'modal' ? 'dialog' : 'region'}
          aria-modal={presentation === 'modal' ? true : undefined}
          aria-label={presentation === 'modal' ? 'Structured extraction' : 'Structured extraction workflow'}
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
              : 'relative flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-rule-2 bg-paper-0 shadow-float'}
          >
            <header className="flex items-start justify-between gap-3 border-b border-rule-1 px-4 py-3 sm:px-5">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-7 w-7 items-center justify-center rounded-md border border-signal-200 bg-signal-50 text-signal-700">
                  <TableProperties size={14} />
                </span>
                <div>
                  <h2 className="text-[14px] font-semibold text-ink-0">Structured extraction</h2>
                  <p className="mt-0.5 text-[11.5px] text-ink-3">Extract candidate facts from {doc?.name ?? 'the active PDF'}, review them, then download CSV.</p>
                </div>
              </div>
              {presentation === 'modal' && (
                <button type="button" onClick={onClose} aria-label="Close extraction" className="rounded p-1.5 text-ink-3 hover:bg-paper-2 hover:text-ink-0">
                  <X size={14} />
                </button>
              )}
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="border-b border-rule-1 bg-paper-1 px-4 py-3 sm:px-5">
                <p className="label-mono">Fields to extract · up to 10</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {PRESET_FIELDS.map((field) => {
                    const active = fields.includes(field)
                    return (
                      <button
                        key={field}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleField(field)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${active ? 'border-signal-300 bg-signal-50 text-signal-700' : 'border-rule-2 bg-paper-0 text-ink-3 hover:border-signal-200'}`}
                      >
                        {field}
                      </button>
                    )
                  })}
                  {fields.filter((field) => !PRESET_FIELDS.includes(field)).map((field) => (
                    <button key={field} type="button" onClick={() => toggleField(field)} className="rounded-full border border-signal-300 bg-signal-50 px-2.5 py-1 text-[11px] text-signal-700">
                      {field} <span aria-hidden>×</span>
                    </button>
                  ))}
                </div>
                <form
                  className="mt-2 flex gap-1.5"
                  onSubmit={(event) => {
                    event.preventDefault()
                    addCustomField()
                  }}
                >
                  <input
                    value={customField}
                    onChange={(event) => setCustomField(event.target.value)}
                    maxLength={80}
                    placeholder="Add a custom field, e.g. Renewal notice period"
                    className="min-w-0 flex-1 rounded-md border border-rule-2 bg-paper-0 px-2.5 py-1.5 text-[11.5px] text-ink-0 placeholder:text-ink-4 focus:border-signal-400 focus:outline-none"
                  />
                  <Button type="submit" size="sm" variant="secondary" leading={<Plus size={12} />} disabled={!customField.trim() || fields.length >= 10}>
                    Add
                  </Button>
                </form>
                <details className="mt-3 rounded-md border border-rule-1 bg-paper-0" aria-label="Saved extraction templates">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-[11px] font-medium text-ink-2 [&::-webkit-details-marker]:hidden">
                    <span>Saved templates</span>
                    <span className="text-[10px] font-normal text-ink-4">{templates.length} saved</span>
                  </summary>
                  <div className="border-t border-rule-1 px-3 py-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      <select
                        value={selectedTemplateId}
                        onChange={(event) => setSelectedTemplateId(event.target.value)}
                        aria-label="Choose a saved extraction template"
                        className="min-w-[150px] flex-1 rounded-md border border-rule-2 bg-paper-0 px-2 py-1.5 text-[11px] text-ink-1 focus:border-signal-400 focus:outline-none"
                      >
                        <option value="">Choose a template…</option>
                        {templates.map((template) => (
                          <option key={template.id} value={template.id}>{template.name} · {template.fields.length} fields</option>
                        ))}
                      </select>
                      <Button size="sm" variant="secondary" onClick={applyTemplate} disabled={!selectedTemplateId}>
                        Apply
                      </Button>
                      <Button size="sm" variant="ghost" onClick={removeTemplate} disabled={!selectedTemplateId} aria-label="Remove selected template" leading={<X size={11} />} />
                    </div>
                    <form
                      className="mt-1.5 flex gap-1.5"
                      onSubmit={(event) => {
                        event.preventDefault()
                        saveTemplate()
                      }}
                    >
                      <input
                        value={templateName}
                        onChange={(event) => setTemplateName(event.target.value.slice(0, 50))}
                        maxLength={50}
                        placeholder="Name the current field set…"
                        aria-label="Name this extraction template"
                        className="min-w-0 flex-1 rounded-md border border-rule-2 bg-paper-0 px-2 py-1.5 text-[11px] text-ink-1 placeholder:text-ink-4 focus:border-signal-400 focus:outline-none"
                      />
                      <Button type="submit" size="sm" variant="secondary" disabled={!templateName.trim() || fields.length === 0} leading={<Save size={11} />}>
                        Save fields
                      </Button>
                    </form>
                    <p className="mt-1.5 text-[9.5px] text-ink-4">Templates stay in this browser; they are not sent to the server.</p>
                  </div>
                </details>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[10.5px] leading-relaxed text-ink-4">Every row includes its source page and a quote. AI output is a draft; offline mode uses a best-effort text scan.</p>
                  <Button size="sm" variant="primary" onClick={() => void extract()} disabled={!doc || loading || fields.length === 0} leading={loading ? <LoaderCircle size={12} className="animate-spin" /> : <Search size={12} />}>
                    {loading ? 'Extracting…' : 'Extract fields'}
                  </Button>
                </div>
                {error && <p role="alert" className="mt-2 rounded-md border border-rose-line bg-rose-soft px-2.5 py-2 text-[11px] text-rose-ink">{error}</p>}
              </div>

              <div className="p-4 sm:p-5">
                {rows.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-rule-2 bg-paper-1 px-4 py-8 text-center">
                    <FileSpreadsheet size={20} className="mx-auto text-ink-4" />
                    <p className="mt-2 text-[12px] font-medium text-ink-1">No extraction table yet</p>
                    <p className="mt-1 text-[11px] text-ink-4">Choose fields and run extraction. You can edit values and exclude rows before export.</p>
                  </div>
                ) : (
                  <>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[12px] font-semibold text-ink-0">Review extracted rows</p>
                        <p className="mt-0.5 text-[10.5px] text-ink-4">{selectedCount} of {rows.length} included · click a quote to open its PDF page.</p>
                      </div>
                      <Button size="sm" variant="ghost" onClick={() => setRows((current) => current.map((row) => ({ ...row, included: true })))} leading={<RotateCcw size={11} />}>
                        Include all
                      </Button>
                    </div>
                    <div className="max-h-[44vh] overflow-auto rounded-lg border border-rule-1">
                      <table className="w-full min-w-[760px] border-collapse text-left">
                        <thead className="sticky top-0 z-10 bg-paper-1">
                          <tr className="border-b border-rule-1 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
                            <th className="w-10 px-2 py-2">Use</th>
                            <th className="w-36 px-2 py-2">Field</th>
                            <th className="w-56 px-2 py-2">Value · editable</th>
                            <th className="px-2 py-2">Source evidence</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((row) => (
                            <tr key={row.id} className={`border-b border-rule-1 align-top last:border-0 ${row.included ? '' : 'opacity-45'}`}>
                              <td className="px-2 py-2.5 text-center">
                                <input aria-label={`Include ${row.field} row`} type="checkbox" checked={row.included} onChange={(event) => updateRow(row.id, { included: event.target.checked })} className="accent-signal-600" />
                              </td>
                              <td className="px-2 py-2.5 text-[11px] font-medium text-ink-1">{row.field}</td>
                              <td className="px-2 py-2">
                                <textarea aria-label={`Edit ${row.field} value`} value={row.value} onChange={(event) => updateRow(row.id, { value: event.target.value })} rows={2} className="w-full resize-y rounded border border-rule-1 bg-paper-0 px-2 py-1.5 text-[11px] leading-relaxed text-ink-0 focus:border-signal-300 focus:outline-none" />
                              </td>
                              <td className="px-2 py-2">
                                <button type="button" onClick={() => onOpenEvidence(row.page, row.quote)} className="block w-full rounded border-l-2 border-signal-200 bg-paper-1 px-2 py-1.5 text-left hover:bg-signal-50/50" title={row.page ? `Open page ${row.page}` : 'Page unavailable'}>
                                  <span className="flex items-center gap-1 font-mono text-[9px] text-signal-700"><Quote size={9} /> {row.source_id} · {row.page ? `p.${row.page}` : 'page unavailable'}</span>
                                  <span className="mt-1 block whitespace-pre-wrap text-[10.5px] leading-relaxed text-ink-2">{row.quote}</span>
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-rule-1 bg-paper-1 px-4 py-3 sm:px-5">
              <p className="text-[10.5px] text-ink-4">Verify critical values against the cited page before reuse.</p>
              <div className="flex items-center gap-2">
                {presentation === 'modal' && <Button variant="ghost" onClick={onClose}>Close</Button>}
                <Button variant="primary" disabled={!selectedCount} onClick={exportCsv} leading={<Download size={12} />}>
                  Download CSV
                </Button>
              </div>
            </footer>
          </motion.section>
        </div>
      )}
    </AnimatePresence>
  )
}
