import { cn } from '../../lib/cn'

/**
 * DocuLens mark — a lens aperture opening onto a document edge.
 * Pure SVG so it stays crisp at 16px (favicon) and 40px (header).
 */
export function DocuLensMark({
  size = 28,
  className,
  tone = 'default',
}: {
  size?: number
  className?: string
  tone?: 'default' | 'inverse'
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      <rect x="1" y="1" width="38" height="38" rx="10" fill={tone === 'inverse' ? 'rgba(255,255,255,0.08)' : '#0c1015'} />
      {/* document sheet */}
      <path
        d="M12 9.5h9.5L27 15v15.5H12z"
        stroke={tone === 'inverse' ? '#9dc0ff' : '#7fa8f7'}
        strokeWidth="1.6"
        strokeLinejoin="round"
        opacity="0.95"
      />
      <path d="M21.2 9.6v5.6H27" stroke={tone === 'inverse' ? '#9dc0ff' : '#7fa8f7'} strokeWidth="1.6" strokeLinejoin="round" />
      {/* aperture ring */}
      <circle cx="21.5" cy="23" r="7.2" stroke={tone === 'inverse' ? '#8ff0e4' : '#4fd6c6'} strokeWidth="1.8" />
      <circle cx="21.5" cy="23" r="3.1" stroke={tone === 'inverse' ? '#ffffff' : '#ffffff'} strokeWidth="1.4" opacity="0.95" />
      {/* handle / lens grip */}
      <path d="M26.6 28.1 30.6 32" stroke={tone === 'inverse' ? '#8ff0e4' : '#4fd6c6'} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}

export function Wordmark({ className, tone = 'default' }: { className?: string; tone?: 'default' | 'inverse' }) {
  return (
    <span className={cn('flex items-baseline gap-[3px] select-none', className)}>
      <span
        className={cn(
          'text-[17px] font-semibold tracking-[-0.025em]',
          tone === 'inverse' ? 'text-white' : 'text-ink-0',
        )}
      >
        DocuLens
      </span>
      <span
        className={cn(
          'font-mono text-[9px] font-medium uppercase tracking-[0.16em]',
          tone === 'inverse' ? 'text-white/45' : 'text-ink-4',
        )}
      >
        v2
      </span>
    </span>
  )
}

export function LogoLockup({
  size = 28,
  className,
  subtitle,
  tone = 'default',
}: {
  size?: number
  className?: string
  subtitle?: string
  tone?: 'default' | 'inverse'
}) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <DocuLensMark size={size} tone={tone} />
      <div className="flex flex-col leading-none">
        <Wordmark tone={tone} />
        {subtitle && (
          <span
            className={cn(
              'mt-1 font-mono text-[9px] uppercase tracking-[0.15em]',
              tone === 'inverse' ? 'text-white/40' : 'text-ink-4',
            )}
          >
            {subtitle}
          </span>
        )}
      </div>
    </div>
  )
}
