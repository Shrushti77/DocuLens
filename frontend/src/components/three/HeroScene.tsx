import { AnimatePresence, motion } from 'framer-motion'
import { Eye, Sparkles } from 'lucide-react'
import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { useReducedMotion, useWebGLSupport } from '../../hooks/useMedia'
import { cn } from '../../lib/cn'
import type { NodeKind } from './DocumentCore'

const DocumentCoreScene = lazy(() =>
  import('./DocumentCore').then((mod) => ({ default: mod.DocumentCoreScene })),
)

interface HoverNode {
  label: string
  detail: string
  kind: NodeKind
}

function StaticPoster() {
  return (
    <svg viewBox="0 0 640 520" className="h-full w-full" role="img" aria-label="Illustration of document pages being read by a lens">
      <defs>
        <linearGradient id="pg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#f1f2ee" />
        </linearGradient>
        <radialGradient id="lens" cx="0.4" cy="0.35" r="0.8">
          <stop offset="0" stopColor="#dce8ff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#b8ccfa" stopOpacity="0.25" />
        </radialGradient>
      </defs>
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(${180 + i * 26} ${60 + i * 22}) rotate(${-2 + i * 1.2} 140 180)`}>
          <rect width="290" height="380" rx="6" fill="url(#pg)" stroke="#d3cfc4" strokeWidth="1.4" opacity={1 - i * 0.18} />
          {i === 2 &&
            Array.from({ length: 10 }).map((_, r) => (
              <rect key={r} x="28" y={70 + r * 26} width={r % 3 === 2 ? 150 : 220} height="7" rx="3.5" fill="#cfd3db" />
            ))}
        </g>
      ))}
      <circle cx="352" cy="286" r="112" fill="none" stroke="#1b222c" strokeWidth="9" opacity="0.9" />
      <circle cx="352" cy="286" r="92" fill="url(#lens)" stroke="#2e63e0" strokeWidth="2.5" />
      <line x1="432" y1="366" x2="486" y2="420" stroke="#1b222c" strokeWidth="14" strokeLinecap="round" />
      {[
        [430, 170],
        [520, 268],
        [438, 402],
      ].map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r="7" fill={i === 1 ? '#0d8a84' : '#2e63e0'} />
          <line x1={x} y1={y} x2={352} y2={286} stroke={i === 1 ? '#0d8a84' : '#2e63e0'} strokeWidth="1.4" strokeDasharray="5 5" opacity="0.5" />
        </g>
      ))}
    </svg>
  )
}

export function HeroScene({ className }: { className?: string }) {
  const webgl = useWebGLSupport()
  const reducedMotion = useReducedMotion()
  const [inView, setInView] = useState(true)
  const [node, setNode] = useState<HoverNode | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { threshold: 0.05 },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const show3d = webgl && inView

  return (
    <div ref={containerRef} className={cn('relative overflow-hidden', className)}>
      {/* engineering backdrop */}
      <div className="pointer-events-none absolute inset-0 bg-blueprint opacity-70" aria-hidden />
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden
        style={{
          background:
            'radial-gradient(120% 90% at 62% 42%, rgba(255,255,255,0) 30%, rgba(250,249,246,0.85) 78%, #faf9f6 100%)',
        }}
      />

      <div className="relative h-[380px] w-full sm:h-[460px] lg:h-[560px]">
        {show3d ? (
          <Suspense fallback={<div className="h-full w-full" />}>
            <DocumentCoreScene
              onNodeHover={(hovered) => setNode(hovered)}
              quality={reducedMotion ? 'low' : 'high'}
            />
          </Suspense>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center px-6 py-6">
            <div className="max-w-md">
              <StaticPoster />
            </div>
          </div>
        )}
      </div>

      {/* Live annotation layer fed by the actual hovered 3D node */}
      <div className="pointer-events-none absolute inset-x-4 bottom-4 flex items-end justify-between gap-3 sm:inset-x-6">
        <AnimatePresence mode="wait">
          {node ? (
            <motion.div
              key={node.label}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.16 }}
              className="max-w-[280px] rounded-lg border border-rule-2 bg-paper-0/92 p-3 shadow-lift backdrop-blur"
            >
              <div className="flex items-center gap-1.5">
                {node.kind === 'visual' ? <Eye size={11} className="text-diagram-600" /> : <Sparkles size={11} className="text-signal-600" />}
                <span className="font-mono text-[9.5px] uppercase tracking-[0.13em] text-ink-3">
                  {node.kind === 'visual' ? 'vision layer' : 'text layer'}
                </span>
              </div>
              <p className="mt-1 text-[12.5px] font-medium leading-snug text-ink-0">{node.label}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-ink-3">{node.detail}</p>
            </motion.div>
          ) : (
            <motion.p
              key="hint"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex items-center gap-1.5 rounded-full border border-rule-1 bg-paper-0/85 px-2.5 py-1 font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-4 backdrop-blur"
            >
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-diagram-500" />
              {show3d ? 'Drag / hover the scene' : 'Static preview — WebGL off'}
            </motion.p>
          )}
        </AnimatePresence>
        <div className="hidden shrink-0 flex-col items-end gap-1 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-4 sm:flex">
          <span>faiss 0.5 · bm25 0.5</span>
          <span>chunk 1200 / 400</span>
        </div>
      </div>
    </div>
  )
}
