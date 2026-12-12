/**
 * Single source of truth for the DocuLens workspace.
 *
 * Mirrors the backend contract honestly: one indexed primary document, an
 * optional separate comparison PDF, one shared conversation, and an explicit
 * pipeline mode (`full` vs `demo`).
 */

import { create } from 'zustand'
import * as api from '../lib/api'
import { clearDocumentAnnotations } from '../lib/documentAnnotations'
import type {
  AskTurn,
  Capabilities,
  ComparisonInfo,
  DocumentInfo,
  EvidenceCitation,
  RetrievedChunk,
} from '../lib/types'
import { toast } from './toasts'

export type AppStatus = 'booting' | 'idle' | 'uploading' | 'processing' | 'ready' | 'error'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: number
  pending?: boolean
  error?: string
  mode?: 'llm' | 'demo'
  model?: string | null
  chunks?: RetrievedChunk[]
  citations?: EvidenceCitation[]
  evidenceStatus?: 'supported' | 'partial' | 'none'
  elapsed?: number
  warnings?: string[]
}

interface AppStore {
  status: AppStatus
  bootError: string | null
  capabilities: Capabilities | null
  document: DocumentInfo | null
  comparison: ComparisonInfo | null
  messages: ChatMessage[]
  uploadProgress: number
  processingStage: string
  ingestLog: string[]
  askPending: boolean
  askController: AbortController | null
  sourcePage: number | null
  sourceQuote: string | null
  activeChunk: number | null

  init: () => Promise<void>
  upload: (file: File) => Promise<void>
  reset: () => Promise<void>
  ask: (question: string) => Promise<void>
  retryLast: () => void
  cancelAsk: () => void
  setSourcePage: (page: number | null) => void
  setSourceCitation: (page: number | null, quote: string | null) => void
  setActiveChunk: (index: number | null) => void
  setComparison: (comparison: ComparisonInfo | null) => void
  clearConversation: () => Promise<void>
}

let messageCounter = 0
const nextId = (prefix: string) => {
  messageCounter += 1
  return `${prefix}-${Date.now()}-${messageCounter}`
}

const STAGE_COPY: Record<string, string> = {
  receiving: 'Receiving document',
  parsing: 'Extracting text and tables',
  pages: 'Scanning pages for visuals',
  vision: 'Reading charts and diagrams',
  page_done: 'Scanning pages for visuals',
  chunking: 'Chunking and embedding',
  ready: 'Index ready',
}

function stageLabel(payload: { stage: string; page?: number; total_pages?: number }): string {
  const base = STAGE_COPY[payload.stage] ?? payload.stage
  if (payload.stage === 'vision' && payload.page) {
    return `Describing visuals — page ${payload.page} of ${payload.total_pages ?? '?'}`
  }
  if ((payload.stage === 'page_done' || payload.stage === 'pages') && payload.total_pages) {
    return `${base} — ${payload.page ?? 0}/${payload.total_pages}`
  }
  return base
}

function turnsToMessages(turns: AskTurn[]): ChatMessage[] {
  const out: ChatMessage[] = []
  for (const turn of turns) {
    out.push({
      id: nextId('user'),
      role: 'user',
      content: turn.question,
      createdAt: Date.now(),
    })
    out.push({
      id: nextId('assistant'),
      role: 'assistant',
      content: turn.answer,
      createdAt: Date.now(),
      mode: turn.mode,
      model: turn.model,
      chunks: turn.chunks,
      citations: turn.citations ?? [],
      evidenceStatus: turn.evidence_status ?? 'none',
      elapsed: turn.elapsed,
      warnings: turn.warnings,
    })
  }
  return out
}

export const useApp = create<AppStore>((set, get) => ({
  status: 'booting',
  bootError: null,
  capabilities: null,
  document: null,
  comparison: null,
  messages: [],
  uploadProgress: 0,
  processingStage: '',
  ingestLog: [],
  askPending: false,
  askController: null,
  sourcePage: null,
  sourceQuote: null,
  activeChunk: null,

  init: async () => {
    try {
      const session = await api.checkSession()
      set({
        capabilities: session.capabilities,
        document: session.document,
        comparison: session.comparison ?? null,
        messages: turnsToMessages(session.history ?? []),
        status: session.ready ? 'ready' : 'idle',
        bootError: null,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      set({ status: 'error', bootError: message })
      toast.error('Cannot reach the DocuLens server', message)
    }
  },

  upload: async (file: File) => {
    const { status } = get()
    if (status === 'uploading' || status === 'processing') return
    const previousDocument = get().document

    set({
      status: 'uploading',
      uploadProgress: 0,
      processingStage: 'Receiving document',
      ingestLog: [],
      messages: [],
      document: null,
      comparison: null,
      activeChunk: null,
      sourcePage: null,
      sourceQuote: null,
    })

    const controller = new AbortController()
    const poll = window.setInterval(async () => {
      try {
        const session = await api.checkSession()
        if (session.progress) {
          set((state) => ({
            processingStage: stageLabel(session.progress),
            status:
              state.status === 'uploading' && session.status === 'processing'
                ? 'processing'
                : state.status,
          }))
        }
      } catch {
        /* polling is best-effort; a failed poll must not break the upload */
      }
    }, 1200)

    try {
      const result = await api.uploadPdf(
        file,
        (percent) => {
          set({ uploadProgress: percent })
          if (percent >= 100) set({ status: 'processing' })
        },
        controller.signal,
      )
      window.clearInterval(poll)
      if (previousDocument && !clearDocumentAnnotations(previousDocument)) {
        toast.warning('Local notes could not be cleared', 'Review browser storage before reusing this device.')
      }
      set({
        status: 'ready',
        document: result.document ?? null,
        comparison: null,
        capabilities: result.capabilities ?? get().capabilities,
        uploadProgress: 100,
        processingStage: '',
        messages: [],
        activeChunk: null,
        sourcePage: null,
        sourceQuote: null,
      })
      if (result.document?.warnings?.length) {
        toast.warning(
          'Document indexed with reduced pipeline',
          result.document.warnings[0],
        )
      } else {
        toast.success(
          'Document ready',
          `${result.chunks ?? 0} chunks indexed across ${result.document?.pages ?? 0} pages.`,
        )
      }
    } catch (error) {
      window.clearInterval(poll)
      const message = error instanceof Error ? error.message : 'Upload failed'
      set({ status: 'error', bootError: message, processingStage: '' })
      toast.error('Could not process that document', message)
    }
  },

  reset: async () => {
    get().askController?.abort()
    const previousDocument = get().document
    try {
      const result = await api.resetSession()
      if (!result.success) throw new Error(result.error ?? 'Reset failed.')
      if (previousDocument && !clearDocumentAnnotations(previousDocument)) {
        toast.warning('Local notes could not be cleared', 'Review browser storage before reusing this device.')
      }
      set({
        status: 'idle',
        document: null,
        comparison: null,
        messages: [],
        uploadProgress: 0,
        processingStage: '',
        askPending: false,
        sourcePage: null,
        sourceQuote: null,
        activeChunk: null,
        bootError: null,
      })
      const session = await api.checkSession()
      set({ capabilities: session.capabilities })
      toast.success('Workspace reset', 'The document, index, conversation, and local page annotations were cleared.')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Reset failed'
      toast.error('Reset failed', message)
    }
  },

  ask: async (question: string) => {
    const trimmed = question.trim()
    if (!trimmed || get().askPending || get().status !== 'ready') return

    const userMessage: ChatMessage = {
      id: nextId('user'),
      role: 'user',
      content: trimmed,
      createdAt: Date.now(),
    }
    const assistantId = nextId('assistant')
    const pendingMessage: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
      pending: true,
    }
    const controller = new AbortController()

    set((state) => ({
      messages: [...state.messages, userMessage, pendingMessage],
      askPending: true,
      askController: controller,
    }))

    const updateAssistant = (patch: Partial<ChatMessage>) => {
      set((state) => ({
        messages: state.messages.map((m) => (m.id === assistantId ? { ...m, ...patch } : m)),
      }))
    }

    try {
      const res = await api.askQuestion(trimmed, controller.signal)
      updateAssistant({
        content: res.result,
        pending: false,
        mode: res.mode,
        model: res.model ?? null,
        chunks: res.chunks,
        citations: res.citations ?? [],
        evidenceStatus: res.evidence_status ?? 'none',
        elapsed: res.elapsed,
        warnings: res.warnings,
      })
      const firstPage = res.chunks?.find((c) => c.page)?.page ?? null
      if (firstPage) set({ sourcePage: firstPage, sourceQuote: null })
    } catch (error) {
      if (controller.signal.aborted) {
        updateAssistant({ pending: false, error: undefined, content: '' })
        set((state) => ({
          messages: state.messages.filter((m) => m.id !== assistantId),
          askPending: false,
          askController: null,
        }))
        return
      }
      const message = error instanceof Error ? error.message : 'Request failed'
      updateAssistant({
        pending: false,
        error: message,
        content: '',
      })
      toast.error('Answer generation failed', message)
    } finally {
      set({ askPending: false, askController: null })
    }
  },

  retryLast: () => {
    const { messages, ask } = get()
    const lastUser = [...messages].reverse().find((m) => m.role === 'user')
    if (lastUser) {
      set((state) => ({
        messages: state.messages.filter((m) => !(m.role === 'assistant' && m.error)),
      }))
      void ask(lastUser.content)
    }
  },

  cancelAsk: () => {
    get().askController?.abort()
  },

  setSourcePage: (page) => set({ sourcePage: page, sourceQuote: null }),
  setSourceCitation: (page, quote) => set({ sourcePage: page, sourceQuote: quote }),
  setActiveChunk: (index) => set({ activeChunk: index }),
  setComparison: (comparison) => set({ comparison }),
  clearConversation: async () => {
    get().askController?.abort()
    try {
      await api.clearConversation()
      set({
        messages: [],
        askPending: false,
        askController: null,
        sourcePage: null,
        sourceQuote: null,
        activeChunk: null,
      })
      toast.info('Conversation cleared', 'The document index is unchanged.')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Conversation could not be cleared.'
      toast.error('Could not clear conversation', message)
    }
  },
}))
