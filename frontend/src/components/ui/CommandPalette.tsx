import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, CornerDownLeft, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useDialogFocus } from '../../hooks/useDialogFocus'
import { cn } from '../../lib/cn'
import { Kbd } from './Button'

export interface Command {
  id: string
  label: string
  hint?: string
  group: string
  shortcut?: string
  icon?: React.ReactNode
  run: () => void
  disabled?: boolean
}

interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  commands: Command[]
  placeholder?: string
}

/**
 * Keyboard-first command palette.
 * Real actions only — every entry is wired to a working handler, and disabled
 * entries state why they cannot run right now.
 */
export function CommandPalette({ open, onClose, commands, placeholder }: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const dialogRef = useDialogFocus<HTMLDivElement>(open, onClose, false)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const pool = q
      ? commands.filter((c) => (c.label + ' ' + (c.hint ?? '') + ' ' + c.group).toLowerCase().includes(q))
      : commands
    return pool
  }, [commands, query])

  const grouped = useMemo(() => {
    const map = new Map<string, Command[]>()
    filtered.forEach((c) => {
      const list = map.get(c.group) ?? []
      list.push(c)
      map.set(c.group, list)
    })
    return [...map.entries()]
  }, [filtered])

  const flat = useMemo(() => grouped.flatMap(([, items]) => items), [grouped])

  useEffect(() => {
    if (open) {
      setQuery('')
      setCursor(0)
      window.setTimeout(() => inputRef.current?.focus(), 40)
    }
  }, [open])

  useEffect(() => setCursor(0), [query])

  useEffect(() => {
    if (!open) return
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setCursor((c) => (c + 1) % Math.max(flat.length, 1))
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setCursor((c) => (c - 1 + flat.length) % Math.max(flat.length, 1))
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        const item = flat[cursor]
        if (item && !item.disabled) {
          item.run()
          onClose()
        }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, flat, cursor, onClose])

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[data-active="true"]')
    active?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  let runningIndex = -1

  return (
    <AnimatePresence>
      {open && (
        <div
          ref={dialogRef}
          tabIndex={-1}
          className="fixed inset-0 z-[130] flex items-start justify-center px-4 pt-[12vh] outline-none"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="absolute inset-0 bg-overlay/65 backdrop-blur-[3px]"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.99 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full max-w-[560px] overflow-hidden rounded-xl border border-rule-2 bg-paper-0 shadow-float"
          >
            <div className="flex items-center gap-2.5 border-b border-rule-1 px-4 py-3">
              <Search size={15} className="text-ink-4" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={placeholder ?? 'Search commands…'}
                className="w-full bg-transparent text-[14px] text-ink-0 placeholder:text-ink-4 focus:outline-none"
                aria-label="Search commands"
              />
              <Kbd>esc</Kbd>
            </div>
            <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-1.5">
              {flat.length === 0 && (
                <p className="px-3 py-8 text-center text-[13px] text-ink-3">
                  No command matches “{query}”.
                </p>
              )}
              {grouped.map(([group, items]) => (
                <div key={group} className="mb-1">
                  <p className="px-2.5 pb-1 pt-2 font-mono text-[9.5px] uppercase tracking-[0.14em] text-ink-4">
                    {group}
                  </p>
                  {items.map((item) => {
                    runningIndex += 1
                    const index = runningIndex
                    const active = index === cursor
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-active={active}
                        disabled={item.disabled}
                        onMouseEnter={() => setCursor(index)}
                        onClick={() => {
                          item.run()
                          onClose()
                        }}
                        className={cn(
                          'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] transition-colors',
                          item.disabled
                            ? 'cursor-not-allowed text-ink-4'
                            : active
                              ? 'bg-signal-50 text-ink-0'
                              : 'text-ink-1 hover:bg-paper-2',
                        )}
                      >
                        <span className={cn('shrink-0', active ? 'text-signal-600' : 'text-ink-3')}>
                          {item.icon ?? <ArrowRight size={13} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{item.label}</span>
                          {item.hint && <span className="block truncate text-[11.5px] text-ink-3">{item.hint}</span>}
                        </span>
                        {item.shortcut && <Kbd>{item.shortcut}</Kbd>}
                        {active && !item.disabled && <CornerDownLeft size={12} className="text-signal-500" />}
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
            <div className="flex items-center gap-3 border-t border-rule-1 bg-paper-1 px-4 py-2 text-[10.5px] text-ink-4">
              <span className="flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd> navigate
              </span>
              <span className="flex items-center gap-1">
                <Kbd>↵</Kbd> run
              </span>
              <span className="ml-auto font-mono uppercase tracking-[0.1em]">DocuLens</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
