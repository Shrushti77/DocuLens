import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowUpRight,
  Download,
  FileUp,
  Home,
  Maximize2,
  MessageSquare,
  GitCompareArrows,
  PanelRight,
  RotateCcw,
  Rows3,
  Sparkles,
  TableProperties,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { LandingPage } from './components/landing/LandingPage'
import { CommandPalette, type Command } from './components/ui/CommandPalette'
import { Toaster } from './components/ui/Toaster'
import { WorkflowRoute } from './components/workspace/WorkflowRoute'
import { Workspace } from './components/workspace/Workspace'
import { useHotkeys } from './hooks/useKeyboard'
import { useTheme } from './hooks/useTheme'
import { useApp } from './store/app'
import { toast } from './store/toasts'

type BaseRoute = 'home' | 'workspace'
type FeatureRoute = 'compare' | 'extract'
type Route = BaseRoute | FeatureRoute

function readRoute(): Route {
  const hash = window.location.hash.replace('#', '')
  if (hash === 'workspace' || hash === 'compare' || hash === 'extract') return hash
  return 'home'
}

export default function App() {
  const status = useApp((s) => s.status)
  const documentInfo = useApp((s) => s.document)
  const init = useApp((s) => s.init)
  const reset = useApp((s) => s.reset)
  const clearConversation = useApp((s) => s.clearConversation)
  const setSourceCitation = useApp((s) => s.setSourceCitation)
  const messages = useApp((s) => s.messages)
  const { theme, toggleTheme } = useTheme()

  const [route, setRoute] = useState<Route>(readRoute)
  const [returnRoute, setReturnRoute] = useState<BaseRoute>('home')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)

  useEffect(() => {
    void init()
  }, [init])

  useEffect(() => {
    const handler = () => {
      const next = readRoute()
      setRoute(next)
      if (next === 'home' || next === 'workspace') setReturnRoute(next)
    }
    window.addEventListener('hashchange', handler)
    return () => window.removeEventListener('hashchange', handler)
  }, [])

  const navigate = useCallback((next: Route) => {
    const nextHash = next === 'home' ? '' : next
    if (window.location.hash.replace(/^#/, '') !== nextHash) window.location.hash = nextHash
    setRoute(next)
    window.scrollTo({ top: 0 })
  }, [])

  const openFeature = useCallback((next: FeatureRoute) => {
    const origin: BaseRoute = route === 'workspace'
      ? 'workspace'
      : route === 'home'
        ? 'home'
        : returnRoute
    setReturnRoute(origin)
    navigate(next)
  }, [navigate, returnRoute, route])

  // The landing page is always the front door. If a document is already
  // indexed (persisted across a reload or a server restart) the hero offers an
  // explicit "resume" action instead of silently jumping into the workspace.

  useHotkeys(
    {
      'mod+k': () => setPaletteOpen((v) => !v),
      'mod+shift+e': () => {
        navigate('workspace')
        setExportOpen(true)
      },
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
        label: 'Export research report',
        group: 'Document',
        icon: <Download size={13} />,
        shortcut: '⌘⇧E',
        disabled: !hasDoc,
        hint: !hasDoc ? 'Load a PDF first' : answered === 0 ? 'Includes saved page notes when available' : `${answered} answers`,
        run: () => {
          navigate('workspace')
          setExportOpen(true)
        },
      },
      {
        id: 'extract',
        label: 'Extract data from this PDF',
        group: 'Document',
        icon: <TableProperties size={13} />,
        hint: hasDoc ? 'Open reviewable field extraction' : 'Opens the upload step first',
        run: () => openFeature('extract'),
      },
      {
        id: 'compare',
        label: 'Compare another PDF',
        group: 'Document',
        icon: <GitCompareArrows size={13} />,
        hint: hasDoc ? 'Keep the primary index unchanged' : 'Opens the primary PDF upload first',
        run: () => openFeature('compare'),
      },
      {
        id: 'theme',
        label: `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`,
        group: 'Preferences',
        icon: <Sparkles size={13} />,
        run: toggleTheme,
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
    [answered, clearConversation, hasDoc, messages.length, navigate, openFeature, reset, theme, toggleTheme],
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
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded focus:bg-action focus:px-3 focus:py-2 focus:text-[12px] focus:text-white"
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
              onOpenExtraction={() => openFeature('extract')}
              onOpenComparison={() => openFeature('compare')}
              theme={theme}
              onToggleTheme={toggleTheme}
              document={documentInfo}
              documentReady={status === 'ready'}
            />
          </motion.div>
        ) : route === 'workspace' ? (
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
              onOpenExtraction={() => openFeature('extract')}
              onOpenComparison={() => openFeature('compare')}
              exportOpen={exportOpen}
              setExportOpen={setExportOpen}
              theme={theme}
              onToggleTheme={toggleTheme}
            />
          </motion.div>
        ) : (
          <motion.div
            key={route}
            id="main"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
          >
            <WorkflowRoute
              workflow={route}
              document={documentInfo}
              documentReady={status === 'ready' && Boolean(documentInfo)}
              theme={theme}
              onToggleTheme={toggleTheme}
              onBack={() => navigate(returnRoute)}
              onOpenEvidence={(page, quote) => {
                if (!page) return
                setSourceCitation(page, quote)
                navigate('workspace')
              }}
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

    </>
  )
}
