/**
 * Persistent pipeline status strip.
 *
 * Deliberately not a fake dashboard: every value comes from the live backend
 * (`/check-session`) or is computed from the real uploaded file.
 */

import { motion } from 'framer-motion'
import {
  Command as CommandIcon,
  FileStack,
  Gauge,
  Maximize2,
  Minimize2,
  Minimize as MinIcon,
  Circle,
} from 'lucide-react'
import { cn } from '../../lib/cn'
import type { Capabilities, DocumentInfo } from '../../lib/types'
import { useApp, type AppStatus } from '../../store/app'
import { Kbd } from '../ui/Button'
import { ThemeToggle } from '../ui/ThemeToggle'
import { Tooltip } from '../ui/Tooltip'
import type { ColorTheme } from '../../hooks/useTheme'

interface StatusBarProps {
  status: AppStatus
  document: DocumentInfo | null
  capabilities: Capabilities | null
  progressText?: string
  onOpenPalette: () => void
  theme: ColorTheme
  onToggleTheme: () => void
  onOpenInspector: () => void
  focusMode: boolean
  onToggleFocus: () => void
  onFullscreen: () => void
  onToggleSources: () => void
  sourcesVisible: boolean
}

const STATUS_COPY: Record<AppStatus, { label: string; tone: string }> = {
  booting: { label: 'Connecting to pipeline', tone: 'bg-amber-line text-amber-ink' },
  idle: { label: 'No document loaded', tone: 'bg-rule-2 text-ink-3' },
  uploading: { label: 'Uploading', tone: 'bg-signal-200 text-signal-700' },
  processing: { label: 'Processing', tone: 'bg-amber-line text-amber-ink' },
  ready: { label: 'Index ready', tone: 'bg-diagram-100 text-diagram-600' },
  error: { label: 'Needs attention', tone: 'bg-rose-line text-rose-ink' },
}

export function StatusBar({
  status,
  document: doc,
  capabilities,
  progressText,
  onOpenPalette,
  theme,
  onToggleTheme,
  onOpenInspector,
  focusMode,
  onToggleFocus,
  onFullscreen,
  onToggleSources,
  sourcesVisible,
}: StatusBarProps) {
  const askPending = useApp((s) => s.askPending)
  const copy = STATUS_COPY[status]
  const busy = status === 'uploading' || status === 'processing' || askPending
  const mode = capabilities?.mode ?? 'demo'

  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-rule-1 bg-paper-0 pl-2 pr-1.5 text-[11.5px]">
      <button
        type="button"
        onClick={onOpenPalette}
        className="group flex items-center gap-1.5 rounded px-1.5 py-1 text-ink-2 transition-colors hover:bg-ink-0/[0.05] hover:text-ink-0"
        aria-label="Open command palette"
      >
        <CommandIcon size={13} />
        <span className="hidden font-medium sm:inline">Commands</span>
        <span className="ml-0.5 hidden sm:block"><Kbd>⌘K</Kbd></span>
      </button>

      <span className="h-4 w-px bg-rule-1" aria-hidden />

      <div
        className={cn(
          'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-[3px] font-mono text-[10px] uppercase tracking-[0.09em]',
          copy.tone,
        )}
        role="status"
        aria-live="polite"
      >
        <span className="relative flex h-1.5 w-1.5">
          {busy && (
            <motion.span
              className="absolute inset-0 rounded-full bg-current"
              animate={{ scale: [1, 2.4], opacity: [0.6, 0] }}
              transition={{ duration: 1.4, repeat: Infinity, ease: 'easeOut' }}
            />
          )}
          <span className="relative h-1.5 w-1.5 rounded-full bg-current" />
        </span>
        {busy && progressText ? progressText : copy.label}
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        <ThemeToggle
          theme={theme}
          onToggle={onToggleTheme}
          compact
          className="h-8 w-8 border-transparent bg-transparent shadow-none hover:border-rule-1 hover:bg-paper-2"
        />
        {doc && (
          <>
            <button
              type="button"
              onClick={onOpenInspector}
              className="hidden items-center gap-1.5 rounded px-1.5 py-1 text-ink-3 transition-colors hover:bg-ink-0/[0.05] hover:text-ink-0 sm:flex"
              title="View indexed document details"
            >
              <FileStack size={12} />
              <span className="max-w-[180px] truncate font-medium text-ink-2">{doc.name}</span>
              <span className="hidden font-mono text-[10px] text-ink-4 sm:inline">
                {doc.pages}p · {doc.chunks} chunks
              </span>
            </button>
            <span className="h-4 w-px bg-rule-1" aria-hidden />
          </>
        )}

        <Tooltip label="Sources panel" shortcut="⌘\">
          <button
            type="button"
            onClick={onToggleSources}
            aria-pressed={sourcesVisible}
            className={cn(
              'rounded p-1.5 transition-colors',
              sourcesVisible ? 'bg-signal-50 text-signal-700' : 'text-ink-3 hover:bg-ink-0/[0.05] hover:text-ink-0',
            )}
            aria-label="Toggle retrieved sources panel"
          >
            <Gauge size={13} />
          </button>
        </Tooltip>

        <span className="hidden sm:block">
        <Tooltip label={focusMode ? 'Exit focus mode' : 'Focus reading'} shortcut="F">
          <button
            type="button"
            onClick={onToggleFocus}
            aria-pressed={focusMode}
            className={cn(
              'rounded p-1.5 transition-colors',
              focusMode ? 'bg-signal-50 text-signal-700' : 'text-ink-3 hover:bg-ink-0/[0.05] hover:text-ink-0',
            )}
            aria-label="Toggle focus reading mode"
          >
            {focusMode ? <MinIcon size={13} /> : <Minimize2 size={13} />}
          </button>
        </Tooltip>
        </span>

        <span className="hidden sm:block">
        <Tooltip label="Fullscreen" shortcut="⇧F">
          <button
            type="button"
            onClick={onFullscreen}
            className="rounded p-1.5 text-ink-3 transition-colors hover:bg-ink-0/[0.05] hover:text-ink-0"
            aria-label="Toggle fullscreen"
          >
            <Maximize2 size={13} />
          </button>
        </Tooltip>
        </span>

        <span className="hidden h-4 w-px bg-rule-1 sm:block" aria-hidden />

        <span className="hidden sm:block">
        <Tooltip
          label={
            mode === 'full'
              ? 'Full pipeline: all three services configured'
              : 'Demo fallback active: some services are not configured'
          }
        >
          <div
            className={cn(
              'mr-1 flex items-center gap-1.5 rounded-full border px-2 py-[3px] font-mono text-[9.5px] uppercase tracking-[0.1em]',
              mode === 'full'
                ? 'border-diagram-100 bg-diagram-50 text-diagram-600'
                : 'border-amber-line bg-amber-soft text-amber-ink',
            )}
          >
            <Circle size={5} className="fill-current" />
            {mode === 'full' ? 'full pipeline' : 'demo fallback'}
          </div>
        </Tooltip>
        </span>
      </div>
    </div>
  )
}
