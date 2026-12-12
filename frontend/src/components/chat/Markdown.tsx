import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { cn } from '../../lib/cn'
import { CopyButton } from '../ui/CopyButton'

function PreBlock({ children }: { children?: React.ReactNode }) {
  // Extract the raw code text so the copy button copies exactly the snippet.
  const text = extractText(children)
  return (
    <div className="group relative">
      <div className="absolute right-2 top-2 z-10 opacity-0 transition-opacity group-hover:opacity-100">
        <CopyButton
          value={text}
          label="Copy"
          className="bg-white/10 text-white/80 hover:bg-white/20 hover:text-white"
        />
      </div>
      <pre>{children}</pre>
    </div>
  )
}

function extractText(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractText).join('')
  const element = node as { props?: { children?: React.ReactNode } }
  return element.props ? extractText(element.props.children) : ''
}

export function Markdown({
  children,
  className,
  compact,
  onCitationClick,
}: {
  children: string
  className?: string
  compact?: boolean
  onCitationClick?: (sourceId: string) => void
}) {
  const rendered = children.replace(/\[(S\d+)\]/g, '[$1](doculens-cite:$1)')
  return (
    <div className={cn('prose-doculens', compact && 'compact', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => <PreBlock>{children}</PreBlock>,
          a: ({ children, href }) => {
            if (href?.startsWith('doculens-cite:')) {
              const sourceId = href.slice('doculens-cite:'.length)
              return (
                <button
                  type="button"
                  onClick={() => onCitationClick?.(sourceId)}
                  className="mx-0.5 inline-flex cursor-pointer items-center rounded border border-signal-200 bg-signal-50 px-1 py-0.5 align-baseline font-mono text-[0.72em] font-semibold text-signal-700 hover:border-signal-400 hover:bg-signal-100"
                  title={`Open evidence ${sourceId}`}
                >
                  {children}
                </button>
              )
            }
            return (
              <a href={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            )
          },
          table: ({ children }) => (
            <div className="-mx-1 overflow-x-auto">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {rendered}
      </ReactMarkdown>
    </div>
  )
}
