import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cn } from '../../lib/cn'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'ink'
type Size = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
  leading?: ReactNode
  trailing?: ReactNode
}

const BASE =
  'relative inline-flex select-none items-center justify-center gap-2 rounded-md font-medium ' +
  'transition-[background-color,color,box-shadow,transform,border-color] duration-150 ' +
  'disabled:pointer-events-none disabled:opacity-45 active:translate-y-[0.5px] whitespace-nowrap'

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-signal-600 text-white shadow-raise hover:bg-signal-700 border border-signal-700/30 ' +
    'focus-visible:outline-signal-600',
  secondary:
    'bg-paper-0 text-ink-1 border border-rule-2 shadow-raise hover:bg-paper-2 hover:border-ink-4/50',
  ghost: 'text-ink-2 hover:bg-ink-0/[0.055] hover:text-ink-0',
  danger:
    'bg-rose-soft text-rose-ink border border-rose-line hover:bg-[#fbe0e0] hover:text-[#8d2a2a]',
  ink: 'bg-ink-0 text-paper-0 border border-ink-0 hover:bg-ink-1',
}

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3 text-[12.5px]',
  md: 'h-9.5 px-4 text-[13.5px]',
  lg: 'h-11 px-5 text-[14.5px]',
  icon: 'h-9 w-9',
  'icon-sm': 'h-7.5 w-7.5',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'secondary', size = 'md', loading, leading, trailing, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cn(BASE, VARIANTS[variant], SIZES[size], className)}
      {...rest}
    >
      {loading ? (
        <span
          aria-hidden
          className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-[1.5px] border-current border-t-transparent opacity-70"
        />
      ) : (
        leading
      )}
      {children}
      {trailing}
    </button>
  )
})

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded border border-rule-2 bg-paper-0',
        'px-1 font-mono text-[10.5px] font-medium text-ink-3 shadow-[0_1px_0_var(--color-rule-2)]',
        className,
      )}
    >
      {children}
    </kbd>
  )
}

type BadgeTone = 'neutral' | 'signal' | 'diagram' | 'amber' | 'rose' | 'violet'

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-paper-2 text-ink-2 border-rule-2',
  signal: 'bg-signal-50 text-signal-700 border-signal-200',
  diagram: 'bg-diagram-50 text-diagram-600 border-diagram-100',
  amber: 'bg-amber-soft text-amber-ink border-amber-line',
  rose: 'bg-rose-soft text-rose-ink border-rose-line',
  violet: 'bg-violet-soft text-violet-ink border-[#d9d2f8]',
}

export function Badge({
  children,
  tone = 'neutral',
  className,
  dot,
}: {
  children: ReactNode
  tone?: BadgeTone
  className?: string
  dot?: boolean
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-[18px]',
        BADGE_TONES[tone],
        className,
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />}
      {children}
    </span>
  )
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn(
        'inline-block h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-ink-4 border-t-ink-1',
        className,
      )}
    />
  )
}

export function Divider({ vertical, className }: { vertical?: boolean; className?: string }) {
  return (
    <div
      role="separator"
      className={cn(vertical ? 'h-full w-px' : 'h-px w-full', 'bg-rule-1', className)}
    />
  )
}
