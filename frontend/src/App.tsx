import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowUpRight,
  Download,
  FileUp,
  Home,
  Maximize2,
  MessageSquare,
  PanelRight,
  RotateCcw,
  Rows3,
  Search,
  Sparkles,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { LandingPage } from './components/landing/LandingPage'
import { CommandPalette, type Command } from './components/ui/CommandPalette'
import { Toaster } from './components/ui/Toaster'
import { Workspace } from './components/workspace/Workspace'
import { useHotkeys } from './hooks/useKeyboard'
import { useApp } from './store/app'
import { toast } from './store/toasts'

type Route = 'home' | 'workspace'

function readRoute(): Route {
  const hash = window.location.hash.replace('#', '')
  return hash === 'workspace' ? 'workspace' : 'home'
}

export default function App() {
  const status = useApp((s) => s.status)
  const documentInfo = useApp((s) => s.document)
  const capabilities = useApp((s) => s.capabilities)
  const init = useApp((s) => s.init)
  const reset = useApp((s) => s.reset)
  const clearConversation = useApp((s) => s.clearConversation)
  const messages = useApp((s) => s.messages)

  const [route, setRoute] = useState<Route>(readRoute)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)

  useEffect(() => {
    void init()
  }, [init])

  useEffect(() => {
    const handler = () => setRoute(readRoute())
    window.addEventListener('hashchange', handler)
    return () => window.removeEventListener('hashchange', handler)
  }, [])

  const navigate = useCallback((next: Route) => {
    window.location.hash = next === 'workspace' ? 'workspace' : ''
    setRoute(next)
    window.scrollTo({ top: 0 })
  }, [])

  // The landing page is always the front door. If a document is already
  // indexed (persisted across a reload or a server restart) the hero offers an
  // explicit "resume" action instead of silently jumping into the workspace.

  useHotkeys(
    {
      'mod+k': () => setPaletteOpen((v) => !v),
      'mod+shift+e': () => setExportOpen(true),
    },
    { allowInInputs: true },
  )

  const hasDoc = Boolean(documentInfo) && status === 'ready'
  const answered = messages.filter((m) => m.role === 'assistant' && !m.pending && !m.error).length

  const commands = useMemo<Command[]>(
    () => [
      {
        id: 'workspace',
        label: 'Open the workspace',
        group: 'Navigate',
        icon: <Rows3 size={13} />,
        shortcut: 'G W',
        run: () => navigate('workspace'),
      },
      {
        id: 'home',
        label: 'Go to the overview page',
        group: 'Navigate',
        icon: <Home size={13} />,
        run: () => navigate('home'),
      },
      {
        id: 'upload',
        label: hasDoc ? 'Replace the current document' : 'Upload a PDF',
        group: 'Document',
        icon: <FileUp size={13} />,
        hint: hasDoc ? 'Clears the index and conversation' : undefined,
        run: () => {
          navigate('workspace')
          if (hasDoc) void reset()
          window.setTimeout(() => {
            const input = document.querySelector<HTMLInputElement>('input[type="file"]')
            input?.click()
          }, 260)
        },
      },
      {
        id: 'export',
        label: 'Export research transcript',
        group: 'Document',
        icon: <Download size={13} />,
        shortcut: '⌘⇧E',
        disabled: answered === 0,
        hint: answered === 0 ? 'Ask at least one question first' : `${answered} answers`,
        run: () => setExportOpen(true),
      },
      {
        id: 'sources',
        label: 'Toggle the inspector panel',
        group: 'Layout',
        icon: <PanelRight size={13} />,
        shortcut: '⌘\\',
        run: () => {
          navigate('workspace')
          window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', ctrlKey: true }))
        },
      },
      {
        id: 'focus',
        label: 'Toggle focus reading mode',
        group: 'Layout',
        icon: <Maximize2 size={13} />,
        shortcut: 'F',
        run: () => {
          navigate('workspace')
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }))
        },
      },
      {
        id: 'clear-chat',
        label: 'Clear the conversation',
        group: 'Document',
        icon: <MessageSquare size={13} />,
        disabled: messages.length === 0,
        run: clearConversation,
      },
      {
        id: 'feedback',
        label: 'Open a question in the assistant',
        group: 'Assistant',
        icon: <Sparkles size={13} />,
        hint: 'Focuses the composer with “/”',
        run: () => {
          navigate('workspace')
          window.setTimeout(() => {
            const area = document.querySelector<HTMLTextAreaElement>('textarea')
            area?.focus()
          }, 320)
        },
      },
      {
        id: 'api-docs',
        label: 'View the API documentation',
        group: 'Reference',
        icon: <ArrowUpRight size={13} />,
        run: () => window.open('/docs', '_blank', 'noopener'),
      },
      {
        id: 'reset',
        label: 'Reset the session',
        group: 'Document',
        icon: <RotateCcw size={13} />,
        disabled: !hasDoc,
        hint: !hasDoc ? 'No document is loaded' : 'Deletes the index and PDF copy',
        run: () => {
          if (window.confirm('Clear the document, index and conversation?')) void reset()
        },
      },
    ],
    [answered, clearConversation, hasDoc, messages.length, navigate, reset],
  )

  // Global hint the first time someone lands on the workspace
  useEffect(() => {
    if (status === 'ready' && documentInfo && route === 'workspace') {
      const key = 'doculens.welcomed'
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1')
        toast.info('Document indexed', 'Ask a question on the right, or press ⌘K for commands.')
      }
    }
  }, [status, documentInfo, route])

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded focus:bg-ink-0 focus:px-3 focus:py-2 focus:text-[12px] focus:text-white"
      >
        Skip to content
      </a>

      <AnimatePresence mode="wait" initial={false}>
        {route === 'home' ? (
          <motion.div
            key="home"
            id="main"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
          >
            <LandingPage
              onOpen={() => navigate('workspace')}
              onOpenPalette={() => setPaletteOpen(true)}
              capabilities={capabilities}
              document={documentInfo}
              documentReady={status === 'ready'}
            />
          </motion.div>
        ) : (
          <motion.div
            key="workspace"
            id="main"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
          >
            <Workspace
              onHome={() => navigate('home')}
              onOpenPalette={() => setPaletteOpen(true)}
              onOpenExport={() => setExportOpen(true)}
              exportOpen={exportOpen}
              setExportOpen={setExportOpen}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={commands}
        placeholder="Search commands, panels and actions…"
      />
      <Toaster />

      {/* Floating palette trigger for touch/desktop discoverability */}
      {!paletteOpen && route === 'home' && (
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="fixed bottom-4 right-4 z-[90] hidden items-center gap-2 rounded-full border border-rule-2 bg-paper-0/95 px-3 py-2 text-[11.5px] font-medium text-ink-2 shadow-float backdrop-blur transition-colors hover:text-ink-0 lg:flex"
          aria-label="Open command palette"
        >
          <Search size={12} />
          Commands
          <span className="rounded border border-rule-2 bg-paper-1 px-1 font-mono text-[9.5px] text-ink-3">⌘K</span>
        </button>
      )}
    </>
  )
}
