import { AnimatePresence, motion } from 'framer-motion'
import { useId, useState, type ReactNode } from 'react'
import { cn } from '../../lib/cn'

interface TooltipProps {
  label: ReactNode
  shortcut?: string
  side?: 'top' | 'bottom' | 'left' | 'right'
  children: ReactNode
  className?: string
  delay?: number
}

const SIDE_CLASS: Record<NonNullable<TooltipProps['side']>, string> = {
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
  left: 'right-full top-1/2 -translate-y-1/2 mr-2',
  right: 'left-full top-1/2 -translate-y-1/2 ml-2',
}

/** Accessible tooltip: focus/hover triggered, `aria-describedby` wired up. */
export function Tooltip({ label, shortcut, side = 'bottom', children, className }: TooltipProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const [timer, setTimer] = useState<number | null>(null)

  const show = () => {
    if (timer) window.clearTimeout(timer)
    setTimer(window.setTimeout(() => setOpen(true), 180))
  }
  const hide = () => {
    if (timer) window.clearTimeout(timer)
    setOpen(false)
  }

  return (
    <span
      className={cn('relative inline-flex', className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocusCapture={() => setOpen(true)}
      onBlurCapture={() => setOpen(false)}
      aria-describedby={open ? id : undefined}
    >
      {children}
      <AnimatePresence>
        {open && (
          <motion.span
            id={id}
            role="tooltip"
            initial={{ opacity: 0, y: side === 'top' ? 4 : -4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className={cn(
              'pointer-events-none absolute z-[90] flex items-center gap-2 whitespace-nowrap rounded-md',
              'bg-ink-0 px-2.5 py-1.5 text-[11.5px] font-medium leading-none text-paper-0 shadow-lift',
              SIDE_CLASS[side],
            )}
          >
            {label}
            {shortcut && (
              <kbd className="rounded border border-white/20 bg-white/10 px-1 py-0.5 font-mono text-[10px] tracking-wide text-white/80">
                {shortcut}
              </kbd>
            )}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}
