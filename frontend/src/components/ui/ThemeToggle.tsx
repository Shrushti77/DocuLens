import { Moon, Sun } from 'lucide-react'
import type { ColorTheme } from '../../hooks/useTheme'
import { cn } from '../../lib/cn'

export function ThemeToggle({
  theme,
  onToggle,
  className,
  compact = false,
}: {
  theme: ColorTheme
  onToggle: () => void
  className?: string
  compact?: boolean
}) {
  const next = theme === 'dark' ? 'light' : 'dark'
  const Icon = theme === 'dark' ? Sun : Moon

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-rule-2 bg-paper-0 text-ink-2 shadow-raise transition-[background-color,color,border-color,transform] duration-200 hover:-translate-y-px hover:border-signal-400/60 hover:text-ink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-400/70',
        compact ? 'h-9 w-9' : 'h-9 px-3 text-[11.5px] font-medium',
        className,
      )}
    >
      <Icon size={14} aria-hidden="true" />
      {!compact && <span>{theme === 'dark' ? 'Light' : 'Dark'} theme</span>}
    </button>
  )
}
