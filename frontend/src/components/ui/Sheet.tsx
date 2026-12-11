import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { cn } from '../../lib/cn'

interface SheetProps {
  open: boolean
  onClose: () => void
  side?: 'right' | 'left' | 'bottom'
  title: string
  subtitle?: string
  children: ReactNode
  className?: string
}

const SIDE: Record<NonNullable<SheetProps['side']>, string> = {
  right: 'inset-y-0 right-0 w-[min(440px,92vw)] border-l',
  left: 'inset-y-0 left-0 w-[min(420px,92vw)] border-r',
  bottom: 'inset-x-0 bottom-0 h-[min(82vh,720px)] rounded-t-2xl border-t',
}

/** Responsive drawer used for mobile navigation and the source inspector. */
export function Sheet({ open, onClose, side = 'right', title, subtitle, children, className }: SheetProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[110]" role="dialog" aria-modal="true" aria-label={title}>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="absolute inset-0 bg-ink-0/35 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.div
            initial={{ x: side === 'bottom' ? 0 : side === 'right' ? 32 : -32, y: side === 'bottom' ? 40 : 0, opacity: 0.6 }}
            animate={{ x: 0, y: 0, opacity: 1 }}
            exit={{ x: side === 'bottom' ? 0 : side === 'right' ? 32 : -32, y: side === 'bottom' ? 40 : 0, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}
            className={cn(
              'absolute flex flex-col border-rule-1 bg-paper-1 shadow-float',
              SIDE[side],
              className,
            )}
          >
            <header className="flex items-start justify-between gap-4 border-b border-rule-1 px-5 py-4">
              <div className="min-w-0">
                <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-ink-0">{title}</h2>
                {subtitle && <p className="mt-0.5 text-[12px] text-ink-3">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close panel"
                className="rounded-md p-1.5 text-ink-3 transition-colors hover:bg-paper-2 hover:text-ink-0"
              >
                <X size={16} />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
