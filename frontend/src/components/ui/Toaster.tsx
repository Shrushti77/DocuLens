import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { useToasts, type ToastTone } from '../../store/toasts'

const ICON: Record<ToastTone, typeof Info> = {
  info: Info,
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
}

const ACCENT: Record<ToastTone, string> = {
  info: 'text-signal-600',
  success: 'text-diagram-600',
  error: 'text-rose-ink',
  warning: 'text-amber-ink',
}

export function Toaster() {
  const { toasts, dismiss } = useToasts()
  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[120] flex flex-col items-center gap-2 p-4 sm:items-end sm:p-6"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const Icon = ICON[t.tone]
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border border-rule-2 bg-paper-0/95 p-3.5 shadow-float backdrop-blur"
              role="status"
            >
              <Icon size={16} className={`mt-0.5 shrink-0 ${ACCENT[t.tone]}`} />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium leading-snug text-ink-0">{t.title}</p>
                {t.description && (
                  <p className="mt-1 text-[12px] leading-relaxed text-ink-3">{t.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss notification"
                className="rounded p-1 text-ink-4 transition-colors hover:bg-paper-2 hover:text-ink-1"
              >
                <X size={13} />
              </button>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
